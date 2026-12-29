import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { createApp, createDatabaseCheck } from "../src/app.ts";
import { hashPassword } from "../src/passwords.ts";
import {
  loadRestore,
  RestoreCommitUnknown,
  restoreCompleted,
} from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import {
  claimedUploadSource,
  finishClaimedUpload,
  releaseClaimedUpload,
} from "../src/restore-upload.ts";
import { sendExport } from "./restore-claimed.ts";
import { restoreDatabase } from "./restore-db.ts";
import { fixture, limits, server } from "./restore-fixture.ts";

test("one upload survives late stops and commits once with a lost reply", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "claimed-retry-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "source.zip");
  const admin = {
    personId: await fixture(path),
    passwordHash: await hashPassword(randomUUID()),
  };
  const h = await restoreDatabase();
  const pool = new pg.Pool({
    connectionString: h.url,
    max: 10,
    statement_timeout: 2000,
    connectionTimeoutMillis: 2000,
  });
  t.after(async () => {
    await pool.end();
    await h.close();
  });
  const app = createApp({ checkDatabase: createDatabaseCheck(pool) });
  const { uploads, token, claim } = await sendExport(pool, path);
  const other = await sendExport(pool, path);
  const restoreId = randomUUID();
  const tables = (
    await h.owner.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT IN ('sync_epoch','schema_migration','hum_event_reader')",
    )
  ).rows;
  async function pristine() {
    for (const { tablename } of tables)
      assert.equal(
        (
          await h.owner.query(
            `SELECT FROM public.${pg.escapeIdentifier(tablename)} LIMIT 1`,
          )
        ).rowCount,
        0,
        tablename,
      );
    return (
      await h.owner.query(`SELECT *, 'public'::regnamespace::oid AS schema,
      to_regnamespace('hum_before_restore') AS holding,
      (SELECT jsonb_agg(to_jsonb(s) ORDER BY sequencename) FROM pg_sequences s WHERE schemaname='public') AS sequences FROM sync_epoch`)
    ).rows;
  }
  const initial = await pristine();
  const late = new Error("stop after finish");
  const restoring = { ok: false, error: "restoring" };
  let ticks = 0,
    peak = 0,
    slowest = 0;
  async function poll() {
    const start = Date.now();
    const pending = Promise.all([
      uploads.sweep(),
      uploads.status(token),
      uploads.stop(token),
      uploads.claim(other.token),
      app.request("/health"),
    ]);
    peak = Math.max(peak, pool.totalCount);
    const [, status, stop, attempt, response] = await pending;
    assert.ok(status.ok && status.state === "claimed");
    assert.deepEqual(stop, restoring);
    assert.deepEqual(attempt, restoring);
    assert.equal(response.status, 200);
    assert.equal(pool.waitingCount, 0);
    slowest = Math.max(slowest, Date.now() - start);
    ticks++;
  }
  let release: Promise<string> | undefined;
  for (const mode of ["late", "abort", "backend", "ended", "lost"]) {
    const claimId = await claim();
    // Read the ended case through the browser so replay can finish and the
    // stale owner claim is rejected specifically by the final callback.
    const source =
      mode === "ended"
        ? await uploads.source(token)
        : await claimedUploadSource(h.owner, claimId);
    const check = await checkRestore(source, server, limits);
    assert.ok(check.ok);
    const client = await h.owner.connect();
    client.on("error", () => {});
    const abort = new AbortController();
    let reachedFinish = false;
    if (mode === "lost") {
      const query = client.query.bind(client);
      t.mock.method(
        client,
        "query",
        async (sql: string, params?: unknown[]) => {
          const result = await query(sql, params);
          if (sql === "COMMIT") throw late;
          return result;
        },
      );
    }
    const probes: Promise<void>[] = [];
    let pollError: unknown;
    const timer =
      mode === "lost"
        ? setInterval(() => {
            probes.push(
              poll().catch((error) => {
                pollError = error;
              }),
            );
          }, 1000)
        : undefined;
    try {
      const result = loadRestore({
        client,
        restoreId,
        check,
        admin,
        signal: abort.signal,
        async onProgress(step) {
          if (mode === "ended" && step === "stage")
            assert.equal(
              await releaseClaimedUpload(h.owner, claimId),
              "released",
            );
          if (mode === "lost" && step === "load") await delay(3000);
        },
        async beforeCommit(c) {
          reachedFinish = true;
          await finishClaimedUpload(c, claimId);
          if (mode === "late") throw late;
          if (mode === "abort") abort.abort(late);
          if (mode === "backend") {
            const pid = (await c.query("SELECT pg_backend_pid() AS pid"))
              .rows[0].pid;
            assert.equal(
              (
                await h.admin.query(
                  "SELECT pg_terminate_backend($1,5000) AS killed",
                  [pid],
                )
              ).rows[0].killed,
              true,
            );
          }
          if (mode === "lost") {
            clearInterval(timer);
            await Promise.all(probes);
            if (pollError) throw pollError;
            await poll();
            release = releaseClaimedUpload(h.owner, claimId);
            for (let i = 0; i < 300; i++) {
              if (
                (
                  await h.admin.query(
                    "SELECT FROM pg_locks l JOIN pg_stat_activity a USING(pid) WHERE l.locktype='advisory' AND NOT l.granted AND a.query LIKE '%restore_staging.release%'",
                  )
                ).rowCount
              )
                return;
              await delay(10);
            }
            assert.fail("release did not wait");
          }
        },
      });
      if (mode === "lost") await assert.rejects(result, RestoreCommitUnknown);
      else if (mode === "ended")
        await assert.rejects(result, { reason: "unknown" });
      else if (mode === "backend") await assert.rejects(result);
      else await assert.rejects(result, (e) => e === late);
    } finally {
      clearInterval(timer);
      client.release(true);
    }
    assert.ok(reachedFinish);
    if (mode !== "lost") {
      assert.equal(await releaseClaimedUpload(h.owner, claimId), "released");
      assert.deepEqual(await pristine(), initial);
      const status = await uploads.status(token);
      assert.ok(
        status.ok &&
          status.state === "finalized" &&
          status.received === status.size,
      );
    }
  }
  assert.equal(await release, "gone");
  const fresh = await h.owner.connect();
  try {
    assert.ok(await restoreCompleted(fresh, restoreId));
  } finally {
    fresh.release();
  }
  assert.deepEqual(
    (await h.owner.query("SELECT state,claim_id FROM restore_staging.upload"))
      .rows,
    [{ state: "expired", claim_id: null }],
  );
  assert.equal(
    (await h.owner.query("SELECT FROM restore_staging.upload_part")).rowCount,
    0,
  );
  await assert.rejects(pool.query("SELECT FROM restore_staging.upload"), {
    code: "42501",
  });
  assert.ok(ticks >= 4 && peak < 10 && slowest < 2000);
  t.diagnostic(`${ticks} polls, ${peak} connections, slowest ${slowest} ms`);
});
