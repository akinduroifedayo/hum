// Stage 3: an archive made before 0195, restored in sections with the helpers mended between.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { assertEmpty, check, cluster, compare, finish, pg, REPO, ROOT, say, schema, snapshot, startServer, step } from "./lib.mjs";
import { readBack, refusals } from "./refusals.mjs";

const FIX = path.join(import.meta.dirname, "recovery.sql");
const files = fs.readdirSync(`${REPO}/packages/db/migrations`).filter((f) => f.endsWith(".sql")).sort();
say(`Run folder ${ROOT}`);

function recover(db, archive) {
  assertEmpty(db);
  const ok = [
    db.run("pg_restore", ["--exit-on-error", "--section=pre-data", "-U", "postgres", "-d", "hum"], { stdin: archive }),
    db.run("psql", ["-X", "-a", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "hum"], { stdin: FIX }),
    db.run("pg_restore", ["--exit-on-error", "--section=data", "--section=post-data", "-U", "postgres", "-d", "hum"], { stdin: archive }),
  ];
  say(ok[1].out.trim());
  check(ok.every((r) => r.status === 0), "all three commands finish");
}

check(fs.readFileSync(`${REPO}/README.md`, "utf8").includes(fs.readFileSync(FIX, "utf8")), "recovery.sql is the README's SQL, word for word");

step("The pre-fix archive from stage 1");
const target = cluster("recovered", 55433);
target.start();
recover(target, `${ROOT}/pre-fix.dump`);
const saved = JSON.parse(fs.readFileSync(`${ROOT}/pre-fix.json`, "utf8"));
compare(saved, await snapshot(target), []);
await finish(saved, target, ["0195_checks_survive_restore.sql"]);
const upgraded = cluster("source", 55431);
upgraded.resume();
check(schema(upgraded) === schema(target), "the recovered schema, grants and settings match the source upgraded in place");
upgraded.stop();
await refusals(target);
const hum = await startServer(target, 4872);
await readBack(hum, target);
await hum.stop();
target.stop();

step("An archive from before routes (0090) and time categories (0053): some helpers don't exist yet");
const early = files.filter((f) => f < "0053");
const dir = execFileSync("mktemp", ["-d", `${ROOT}/early-migrations.XXXXXX`], { encoding: "utf8" }).trim();
for (const f of early) fs.copyFileSync(`${REPO}/packages/db/migrations/${f}`, `${dir}/${f}`);
const { migrate } = await import(`${REPO}/packages/db/src/migrate.ts`);
const { createRecord, withActor } = await import(`${REPO}/packages/db/src/records.ts`);
const old = cluster("early-source", 55434);
old.start();
const pool = new pg.Pool({ connectionString: old.url("hum_owner") });
say(`applied ${(await migrate(pool, dir)).length} migrations, the last ${early.at(-1)}`);
await withActor(pool, "system:migration", async (tx) => {
  const org = await createRecord(tx, "organisation", { name: "Northfield Foods" });
  const site = await createRecord(tx, "site", { organisation_id: org.id, name: "Dallas Plant 02", code: "D02", time_zone: "UTC", currency: "USD" });
  const entry = { key: "leaking", name: "Leaking", retired_at: null, retired_by: null };
  const three = { problem: [entry], cause: [entry], remedy: [entry] };
  const types = ["breakdown", "corrective", "improvement", "inspection", "preventive", "safety"];
  await createRecord(tx, "site_closeout_setting", {
    site_id: site.id,
    rules: JSON.stringify(Object.fromEntries(types.map((t) => [t, { required: ["time"], close_automatically: false }]))),
    lists: JSON.stringify(Object.fromEntries(types.map((t) => [t, three]))),
  });
});
await pool.end();
const before = await snapshot(old);
const archive = `${ROOT}/early.dump`;
old.run("pg_dump", ["-U", "postgres", "-Fc", "-d", "hum"], { stdout: archive });
old.stop();
const plain = cluster("early-plain", 55435);
plain.start();
check(plain.run("pg_restore", ["--exit-on-error", "-U", "postgres", "-d", "hum"], { stdin: archive }).status !== 0, "RED: the one-step restore fails for it too");
plain.stop();
const mended = cluster("early-recovered", 55436);
mended.start();
recover(mended, archive);
compare(before, await snapshot(mended), []);
mended.migrate();
const now = (await snapshot(mended))["table site_closeout_setting"];
check(now.rows === 1, "it migrates to this version with its close-out lists");
const rotated = await mended.query("UPDATE sync_epoch SET id = gen_random_uuid() RETURNING base_seq");
check(rotated.rowCount === 1, `new sync identity set, base_seq ${rotated.rows[0].base_seq}`);
mended.stop();
