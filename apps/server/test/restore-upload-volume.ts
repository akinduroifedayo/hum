/** Linux, disposable clusters only. node apps/server/test/restore-upload-volume.ts [photos] */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, open, readFile, rm, stat, statfs } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrationFiles } from "@hum/db";
import pg from "pg";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import {
  claimedUploadSource,
  createRestoreUploads,
  finishClaimedUpload,
  newUploadToken,
  releaseClaimedUpload,
} from "../src/restore-upload.ts";
import { restoreDatabase } from "./restore-db.ts";
import { generate } from "./restore-volume-source.ts";

assert.ok(!process.env.DATABASE_URL, "Use disposable clusters only");
const MiB = 1024 ** 2;
const start = Date.now();
const dir = await mkdtemp(join(tmpdir(), "hum-upload-volume-"));
const path = join(dir, "export.zip");
const disk = await statfs(tmpdir());
const floor = Math.ceil((disk.blocks * disk.bsize) / 5);
const free = disk.bavail * disk.bsize;
// Reserve the archive plus two concurrent copies with 25% for TOAST, indexes and
// metadata. Source closes before staging and replay. Leave 4 GiB for
// WAL and another GiB for catalogs, scratch and unrelated disk activity.
const fixed = 5 * 1024 * MiB;
const count = Math.min(
  Number(process.argv[2] ?? 1056),
  Math.floor(((free - floor - fixed) / 3.5 - 32 * MiB) / (4 * MiB)),
);
const bound = count * 4 * MiB + 32 * MiB;
const quotaBytes = Math.ceil(bound * 1.25);
const reserve = floor + fixed + quotaBytes;
let minimum = free,
  walPeak = 0;
const peaks = new Map<string, number>();
async function available() {
  const fs = await statfs(tmpdir());
  const left = fs.bavail * fs.bsize;
  minimum = Math.min(minimum, left);
  assert.ok(left > floor, "disk reserve reached");
  return left;
}
async function mark(step: string, details: object = {}) {
  console.log(
    JSON.stringify({
      step,
      ms: Date.now() - start,
      used: free - (await available()),
      ...details,
    }),
  );
}
function monitor(pool: pg.Pool) {
  let running: Promise<void> | undefined;
  let problem: unknown;
  async function sample() {
    await available();
    const { rows } = await pool.query<{
      wal: string;
      pid: number;
      who: string;
    }>(`
      SELECT (SELECT sum(size) FROM pg_ls_waldir()) AS wal,pid,usename AS who
      FROM pg_stat_activity WHERE datname=current_database() AND backend_type='client backend'`);
    for (const { pid, who, wal } of rows) {
      walPeak = Math.max(walPeak, Number(wal));
      const status = await readFile(`/proc/${pid}/status`, "utf8").catch(
        () => "",
      );
      const rss = Number(/^VmHWM:\s+(\d+)/m.exec(status)?.[1] ?? 0);
      peaks.set(who, Math.max(peaks.get(who) ?? 0, rss));
    }
  }
  const tick = setInterval(() => {
    if (!running)
      running = sample()
        .catch((e) => {
          problem = e;
        })
        .finally(() => {
          running = undefined;
        });
  }, 200);
  return async () => {
    clearInterval(tick);
    await running;
    if (problem) throw problem;
    await sample();
  };
}

async function run() {
  assert.ok(Number.isSafeInteger(count) && count > 0);
  await mark("budget", {
    free,
    floor,
    quotaBytes,
    bound,
    count,
    required: bound + 2 * quotaBytes + fixed,
  });
  const personId = await generate(path, count, monitor);
  const bytes = (await stat(path)).size;
  assert.ok(bytes <= bound);
  await mark("source closed", { bytes });
  const h = await restoreDatabase();
  const stop = monitor(h.admin);
  const token = newUploadToken();
  const limits = {
    quotaBytes,
    partBytes: MiB,
    uploads: 2,
    freeBytes: async () => (await available()) - reserve,
  };
  const uploads = createRestoreUploads({ pool: h.app, limits });
  async function space(step: string) {
    await h.admin.query("SELECT pg_stat_clear_snapshot()");
    const { rows } = await h.admin.query(`SELECT
      pg_database_size(current_database()) AS db,
      (SELECT sum(size) FROM pg_ls_waldir()) AS wal,
      pg_total_relation_size('restore_staging.upload_part') AS parts,
      (SELECT n_dead_tup FROM pg_stat_all_tables WHERE relid='restore_staging.upload_part'::regclass) AS dead,
      (SELECT n_dead_tup FROM pg_stat_all_tables WHERE relid=(SELECT reltoastrelid FROM pg_class WHERE oid='restore_staging.upload_part'::regclass)) AS toast_dead`);
    await mark(step, rows[0]);
  }
  try {
    const short = createRestoreUploads({
      pool: h.app,
      limits: { ...limits, quotaBytes: bytes },
    });
    assert.deepEqual(await short.start(token, bytes), {
      ok: false,
      error: "no_room",
    });
    await mark("no_room", { freeBytes: await limits.freeBytes() });
    assert.ok((await uploads.start(token, bytes)).ok);
    const file = await open(path);
    try {
      const buf = Buffer.alloc(MiB);
      if (bytes > 2 ** 32) {
        await file.read(buf, 0, 42, bytes - 42);
        assert.equal(buf.readUInt32LE(0), 0x07064b50);
        await mark("ZIP64 locator");
      }
      let at = 0;
      while (at < bytes) {
        const n = Math.min(MiB, bytes - at);
        assert.equal((await file.read(buf, 0, n, at)).bytesRead, n);
        const result = await uploads.append(token, at, buf.subarray(0, n));
        assert.ok(result.ok && result.received === at + n);
        at = result.received;
        if (at === MiB) {
          const app = await h.app.connect();
          const old = (await app.query("SELECT pg_backend_pid() pid")).rows[0]
            .pid;
          app.release(true);
          const status = await uploads.status(token);
          assert.ok(status.ok && status.received === at);
          assert.notEqual(
            (await h.app.query("SELECT pg_backend_pid() pid")).rows[0].pid,
            old,
          );
          at = status.received;
          await mark("resumed", { at });
        }
        if (at % (128 * MiB) === 0) await available();
      }
    } finally {
      await file.close();
    }
    await space("uploaded");
    const admin = { personId, passwordHash: await hashPassword(randomUUID()) };
    const restoreId = randomUUID();
    for (const fail of [true, false]) {
      const claimed = await uploads.claim(token);
      assert.ok(claimed.ok);
      const { claimId } = claimed;
      await mark("claimed", { fail });
      const check = await checkRestore(
        await claimedUploadSource(h.owner, claimId),
        { version: "1.9", migrations: migrationFiles() },
        {
          entries: count + 512,
          indexedRows: count * 10 + 1000,
          metadataBytes: 64 * MiB,
          lineBytes: 2 * MiB,
          expandedBytes: bytes * 2,
        },
      );
      assert.ok(check.ok);
      const files = check.manifest.files.filter((f) => f.record);
      assert.equal(files.length, count);
      await mark("checked", {
        records: check.preview.records,
        files: files.length,
      });
      const client = await h.owner.connect();
      const last = files.at(-1);
      const error = new Error("late stop");
      let failedAt = 0,
        received = 0;
      try {
        const attempt = loadRestore({
          client,
          restoreId,
          admin,
          check: fail
            ? {
                ...check,
                replay: (consumer) =>
                  check.replay({
                    ...consumer,
                    async file(f, chunk) {
                      await consumer.file(f, chunk);
                      if (
                        f.path === last?.path &&
                        (received += chunk.length) === f.bytes
                      ) {
                        await space("last file");
                        failedAt = Date.now();
                        throw error;
                      }
                    },
                  }),
              }
            : check,
          beforeCommit: (c) => finishClaimedUpload(c, claimId),
        });
        if (fail) {
          await assert.rejects(attempt, (e) => e === error);
          assert.ok(failedAt);
          await mark("rollback", { rollbackMs: Date.now() - failedAt });
          assert.equal(
            await releaseClaimedUpload(h.owner, claimId),
            "released",
          );
          await space("released");
          continue;
        }
        const result = await attempt;
        assert.ok(result.ok);
        await mark("committed", result);
        await client.query("SELECT pg_stat_force_next_flush()");
        await space("after commit");
        for (const [table, r] of Object.entries(check.manifest.records)) {
          const got = await client.query(
            `SELECT count(*) FROM public.${pg.escapeIdentifier(table)}`,
          );
          assert.equal(
            Number(got.rows[0].count),
            r.count + Number(table === "audit_entry"),
            table,
          );
        }
        const actual = await client.query<{ media_id: string; sha: string }>(
          "SELECT media_id,encode(sha256(data),'hex') AS sha FROM media_part",
        );
        const hashes = new Map(actual.rows.map((r) => [r.media_id, r.sha]));
        assert.equal(hashes.size, count);
        for (const f of files)
          assert.equal(hashes.get(f.record?.id ?? ""), f.sha256);
        for (const table of ["upload", "upload_part"])
          assert.equal(
            (
              await client.query(
                `SELECT FROM restore_staging.${pg.escapeIdentifier(table)} LIMIT 1`,
              )
            ).rowCount,
            0,
          );
        await space("verified");
        await client.query(
          "VACUUM (ANALYZE) restore_staging.upload_part,restore_staging.upload",
        );
        await space("vacuum");
        await h.admin.query("CHECKPOINT");
        await space("checkpoint");
      } finally {
        client.release(true);
      }
    }
  } finally {
    try {
      await stop();
    } finally {
      await h.close();
    }
  }
}
try {
  await run();
} finally {
  await rm(dir, { recursive: true, force: true });
  await mark("cleaned", {
    peakDisk: free - minimum,
    walPeak,
    backendKiB: Object.fromEntries(peaks),
    nodeKiB: process.resourceUsage().maxRSS,
  });
}
