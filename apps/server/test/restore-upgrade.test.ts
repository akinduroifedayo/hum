import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  copyFile,
  mkdtemp,
  readFile,
  rmdir,
  symlink,
  unlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { migrate, migrationFiles, migrationsDir } from "@hum/db";
import pg from "pg";
import { hashToken } from "../src/auth.ts";
import { hashPassword } from "../src/passwords.ts";
import { fixture } from "./restore-fixture.ts";
import {
  type Install,
  install,
  PASSWORD,
  until,
} from "./restore-job-harness.ts";

const JOBS = "0199_restore_jobs.sql";
const UPGRADE = "0211_restore_job_runner.sql";
/** 0199 was published twice. `migrate()` goes by name, so both are out there. */
const FIRST = fileURLToPath(
  new URL("fixtures/migrations/0199_restore_jobs.first.sql", import.meta.url),
);
const versions = [
  {
    name: "first",
    file: FIRST,
    blob: "f0cb800d71f5df10bef4d63164e50c1310ff7fc0",
    lock: 6_400_199,
  },
  {
    name: "second",
    file: join(migrationsDir, JOBS),
    blob: "df48d3007f47fd79f19f17da9033c1a2290ac580",
    lock: 6_400_200,
  },
];

/** Each function of a restore as PostgreSQL has it, with who may call it. */
async function functions(db: pg.Pool) {
  const { rows } = await db.query<{ name: string; [column: string]: unknown }>(
    `SELECT p.oid::regprocedure::text AS name, pg_get_functiondef(p.oid) AS definition,
       pg_get_userbyid(proowner) AS owner, proacl::text AS acl,
       obj_description(p.oid) AS comment
     FROM pg_proc p JOIN pg_namespace n ON n.oid = pronamespace
     WHERE nspname = 'restore_staging'
        OR (nspname = 'public' AND proname ~ '^hum_.*restore')
     ORDER BY 1`,
  );
  return rows;
}

describe("bringing either 0199 up to date", { timeout: 120_000 }, () => {
  let dir: string;
  let zip: Buffer;
  let personId: string;
  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "hum-restore-upgrade-"));
    const path = join(dir, "export.zip");
    personId = await fixture(path);
    zip = await readFile(path);
    await unlink(path);
  });
  after(() => rmdir(dir));

  /** Orders as the owner's process of that version lets the app, then stops it. */
  async function stoppedOrder(i: Install, lock: number) {
    const token = await i.sent(zip);
    const owner = new pg.Client({ connectionString: i.ownerUrl });
    await owner.connect();
    try {
      await owner.query("SELECT pg_advisory_lock($1)", [lock]);
      const { rows } = await i.app.query<{ refused: string | null }>(
        "SELECT hum_enqueue_restore_job($1, $2, $3, $4) AS refused",
        [
          hashToken(token),
          await i.uploadId(token),
          personId,
          await hashPassword(PASSWORD),
        ],
      );
      assert.equal(rows[0]?.refused, null);
      await owner.query(
        `SELECT restore_staging.release(claim_id) FROM restore_staging.job;
         UPDATE restore_staging.job
         SET state = 'stopped', reason = 'no_room', needed_bytes = 9000, password_hash = NULL`,
      );
    } finally {
      await owner.end();
    }
    return token;
  }

  for (const { name, file, blob, lock } of versions)
    it(`gives a database with the ${name} the functions of a new one, and keeps its order`, async (t) => {
      const text = await readFile(file);
      assert.equal(
        createHash("sha1")
          .update(`blob ${text.length}\0`)
          .update(text)
          .digest("hex"),
        blob,
        "a published migration stays as it was, byte for byte",
      );
      const old = await mkdtemp(join(dir, "old-"));
      const files = migrationFiles().filter((n) => n !== UPGRADE);
      for (const n of files)
        if (n !== JOBS) await symlink(join(migrationsDir, n), join(old, n));
      await copyFile(file, join(old, JOBS));
      const [i, fresh] = await Promise.all([install(t, old), install(t)]);
      for (const n of files) await unlink(join(old, n));
      await rmdir(old);

      const token = await stoppedOrder(i, lock);
      const kept = {
        state: "stopped",
        reason: "no_room",
        neededBytes: 9000,
        canRetry: true,
      };
      assert.deepEqual(await i.progress(token), kept);
      const order = await i.job();
      const earlier = await functions(i.h.owner);

      assert.deepEqual(await migrate(i.h.owner), [UPGRADE]);
      const now = await functions(i.h.owner);
      assert.deepEqual(now, await functions(fresh.h.owner));
      if (name === "second") assert.deepEqual(now, earlier);
      assert.deepEqual(await i.job(), order);
      assert.deepEqual(await i.progress(token), kept);
      assert.deepEqual(await i.staged(), ["finalized"]);
      assert.equal(await i.jobs.available(), false);

      i.runner();
      await until(i.jobs.available, "the runner is there");
      assert.deepEqual(
        await i.setup.confirm(token, { personId, password: PASSWORD }),
        { ok: true },
      );
      assert.deepEqual(await i.settled(token), { state: "complete" });
      assert.equal((await i.organisations()).length, 1);
    });
});
