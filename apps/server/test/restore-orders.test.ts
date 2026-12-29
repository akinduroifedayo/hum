import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { migrationsDir } from "@hum/db";
import pg from "pg";
import { hashToken } from "../src/auth.ts";
import { hashPassword } from "../src/passwords.ts";
import { fixture } from "./restore-fixture.ts";
import {
  freshSetup,
  install,
  JOB_LOCK,
  PASSWORD,
} from "./restore-job-harness.ts";

const idle = { state: "idle" };

describe("ordering a restore as the app", { timeout: 120_000 }, () => {
  let dir: string;
  let zip: Buffer;
  let admin: { personId: string; passwordHash: string };
  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "hum-restore-orders-"));
    const path = join(dir, "export.zip");
    const personId = await fixture(path);
    zip = await readFile(path);
    admin = { personId, passwordHash: await hashPassword(PASSWORD) };
  });
  after(() => rm(dir, { recursive: true, force: true }));

  it("takes one order, only from the browser with the file, and only while someone can carry it out", async (t) => {
    const i = await install(t);
    const [mine, other] = [await i.sent(zip), await i.sent(zip)];
    const uploadId = await i.uploadId(mine);
    const order = { browserHash: hashToken(mine), uploadId, admin };
    const refused = (error: string) => ({ ok: false, error });

    assert.deepEqual(await i.jobs.enqueue(order), refused("unavailable"));
    assert.equal(await i.jobs.available(), false);
    // The app can take the runner's lock, and that makes it no runner.
    const pretender = await i.app.connect();
    await pretender.query("SELECT pg_advisory_lock($1)", [JOB_LOCK]);
    assert.deepEqual(await i.jobs.enqueue(order), refused("unavailable"));
    assert.equal(await i.jobs.available(), false);
    pretender.release(true);
    const runner = await i.idleRunner();
    assert.equal(await i.jobs.available(), true);

    const theirs = { ...order, browserHash: hashToken(other) };
    assert.deepEqual(await i.jobs.enqueue(theirs), refused("conflict"));
    assert.deepEqual(
      await i.jobs.enqueue({ ...order, browserHash: hashToken("guess") }),
      refused("unknown"),
    );
    assert.deepEqual(
      await i.jobs.enqueue({ ...order, uploadId: randomUUID() }),
      refused("conflict"),
    );
    assert.deepEqual(
      await i.jobs.enqueue({ ...order, admin: { ...admin, personId: "me" } }),
      refused("admin_not_eligible"),
    );
    await assert.rejects(
      i.jobs.enqueue({ ...order, admin: { ...admin, passwordHash: PASSWORD } }),
      (err: Error) => !JSON.stringify(err).includes(PASSWORD),
    );
    // The claim isn't kept without its job.
    await i.h.owner.query(
      "ALTER TABLE restore_staging.job ADD CONSTRAINT nobody CHECK (false)",
    );
    await assert.rejects(i.jobs.enqueue(order), { code: "23514" });
    await i.h.owner.query(
      "ALTER TABLE restore_staging.job DROP CONSTRAINT nobody",
    );
    assert.deepEqual(await i.staged(), ["finalized", "finalized"]);
    assert.deepEqual(await i.job(), []);
    assert.deepEqual(await i.progress(mine), idle);

    // Two tabs, a lost answer, and another browser, all at once.
    const again = async () => ({
      ...order,
      admin: { ...admin, passwordHash: await hashPassword(PASSWORD) },
    });
    const orders = await Promise.all([again(), again(), again()]);
    const results = await Promise.all([
      ...orders.map((o) => i.jobs.enqueue(o)),
      i.jobs.enqueue({ ...theirs, uploadId: await i.uploadId(other) }),
    ]);
    const won = results[3]?.ok;
    assert.deepEqual(
      results.slice(0, 3),
      Array(3).fill(won ? refused("restoring") : { ok: true }),
    );
    const winner = won ? other : mine;
    const loser = won ? mine : other;
    assert.deepEqual(await i.staged(), ["claimed", "finalized"]);
    const [job, ...more] = await i.job();
    assert.deepEqual(more, []);
    assert.equal(job.browser_hash, hashToken(winner));

    const bar = {
      state: "restoring",
      organisation: "",
      completed: 0,
      total: 0,
      groups: [],
    };
    assert.deepEqual(await i.progress(winner), { ...bar, mine: true });
    for (const stranger of [loser, null])
      assert.deepEqual(await i.progress(stranger), { ...bar, mine: false });
    for (const token of [winner, loser])
      assert.equal(await i.jobs.takeLogin(hashToken(token)), null);

    // With nobody to carry it out, it doesn't look as if it goes on.
    await runner.leave();
    assert.equal(await i.jobs.available(), false);
    assert.deepEqual(await i.progress(winner), {
      state: "stopped",
      reason: "interrupted",
      canRetry: true,
    });
    for (const stranger of [loser, null])
      assert.deepEqual(await i.progress(stranger), idle);
    assert.equal(
      (
        await i.jobs.enqueue({
          ...order,
          browserHash: hashToken(winner),
          uploadId: job.upload_id,
        })
      ).ok,
      false,
    );
  });

  it("gives the app's role four functions, and no way to the orders", async (t) => {
    const i = await install(t);
    await i.idleRunner();
    const token = await i.sent(zip);
    assert.ok(
      (
        await i.jobs.enqueue({
          browserHash: hashToken(token),
          uploadId: await i.uploadId(token),
          admin,
        })
      ).ok,
    );
    for (const sql of [
      "SELECT * FROM restore_staging.job",
      "SELECT password_hash FROM restore_staging.job",
      "UPDATE restore_staging.job SET browser_hash = 'mine'",
      "DELETE FROM restore_staging.job",
      "INSERT INTO restore_staging.job DEFAULT VALUES",
      "SELECT restore_staging.runner_alive()",
      "SET ROLE hum_owner",
      "ALTER FUNCTION hum_take_restore_login(text) RESET search_path",
    ])
      await assert.rejects(i.app.query(sql), { code: "42501" }, sql);
    const { rows } = await i.h.owner.query(
      `SELECT proname, prosecdef, proconfig FROM pg_proc
       WHERE pronamespace = 'public'::regnamespace
         AND proname ~ '^hum_(enqueue_restore_job|restore_available|restore_job_progress|take_restore_login)$'
       ORDER BY 1`,
    );
    assert.equal(rows.length, 4);
    for (const row of rows)
      assert.deepEqual(
        [row.prosecdef, row.proconfig],
        [true, ["search_path=pg_catalog, pg_temp"]],
      );
    const granted = await i.h.owner.query(
      `SELECT FROM pg_proc p, aclexplode(p.proacl) a
       WHERE p.pronamespace = 'restore_staging'::regnamespace AND a.grantee <> p.proowner
       UNION ALL SELECT FROM pg_class c, aclexplode(c.relacl) a
       WHERE c.relnamespace = 'restore_staging'::regnamespace AND a.grantee <> c.relowner`,
    );
    assert.equal(granted.rowCount, 0);
    const seen = JSON.stringify([
      await i.progress(token),
      await i.progress(null),
      (await i.h.owner.query("SELECT * FROM audit_entry")).rows,
      (await i.h.owner.query("SELECT * FROM hum_event")).rows,
    ]);
    for (const secret of [admin.passwordHash, hashToken(token), token])
      assert.ok(!seen.includes(secret));
  });

  it("leaves no order behind when first run is done another way", async (t) => {
    const i = await install(t);
    await i.idleRunner();
    const token = await i.sent(zip);
    const order = {
      browserHash: hashToken(token),
      uploadId: await i.uploadId(token),
      admin,
    };
    const [setup, ordered] = await Promise.all([
      freshSetup(i.auth),
      i.jobs.enqueue(order),
    ]);
    // Either can be first. The loader refuses an order that a first run beat.
    assert.ok(setup.ok);
    if (!ordered.ok) assert.equal(ordered.error, "already_set_up");
    assert.deepEqual(
      await i.jobs.enqueue({ ...order, browserHash: hashToken("late") }),
      { ok: false, error: "already_set_up" },
    );
    assert.equal(await i.jobs.takeLogin(order.browserHash), null);
  });

  it("runs its migrations again beside a reader, with no lock and no change in staging", async (t) => {
    const i = await install(t);
    const reader = await i.h.owner.connect();
    const db = await i.h.owner.connect();
    try {
      await reader.query(
        "BEGIN; LOCK TABLE restore_staging.job, restore_staging.upload IN ACCESS EXCLUSIVE MODE",
      );
      await db.query("BEGIN; SET LOCAL lock_timeout = '1s'");
      await db.query("CREATE SCHEMA replay; SET LOCAL search_path = replay");
      for (const name of [
        "0199_restore_jobs.sql",
        "0211_restore_job_runner.sql",
      ])
        await db.query(await readFile(join(migrationsDir, name), "utf8"));
      const { rows } = await db.query(
        `SELECT
           (SELECT count(*)::int FROM pg_proc
            WHERE pronamespace = 'replay'::regnamespace) AS functions,
           (SELECT count(*)::int FROM pg_locks l JOIN pg_class c ON c.oid = l.relation
            WHERE l.pid = pg_backend_pid()
              AND c.relnamespace = 'restore_staging'::regnamespace) AS locks,
           (SELECT count(*)::int FROM (
              SELECT xmin FROM pg_class WHERE relnamespace = 'restore_staging'::regnamespace
              UNION ALL
              SELECT xmin FROM pg_proc WHERE pronamespace = 'restore_staging'::regnamespace
            ) o WHERE o.xmin = pg_current_xact_id()::xid) AS changed`,
      );
      assert.deepEqual(rows, [{ functions: 4, locks: 0, changed: 0 }]);
    } finally {
      for (const c of [db, reader]) {
        await c.query("ROLLBACK");
        c.release();
      }
    }
  });

  it("refuses a pool too small for the restore, its file and its progress", async () => {
    const { createRestoreRunner } = await import("../src/restore-runner.ts");
    const owner = new pg.Pool({ max: 2 });
    assert.throws(
      () =>
        createRestoreRunner({ owner, build: {} as never, limits: {} as never }),
      /3 connections/,
    );
  });
});
