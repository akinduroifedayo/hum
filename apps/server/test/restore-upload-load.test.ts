import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it, type TestContext } from "node:test";
import { migrationFiles, migrationsDir } from "@hum/db";
import pg from "pg";
import { createAuthService } from "../src/auth.ts";
import { writePackage } from "../src/full-export-build.ts";
import { hashPassword } from "../src/passwords.ts";
import {
  loadRestore,
  type RestoreInput,
  restoreCompleted,
} from "../src/restore-load.ts";
import { checkRestore, type RestoreSource } from "../src/restore-reader.ts";
import {
  claimedUploadSource,
  createRestoreUploads,
  finishClaimedUpload,
  newUploadToken,
  releaseClaimedUpload,
} from "../src/restore-upload.ts";
import { sha256 } from "./full-export-package.ts";
import { restoreDatabase } from "./restore-db.ts";
import { fixture, limits, photo, server } from "./restore-fixture.ts";
import { PASSWORD } from "./sync-harness.ts";

const PART = 65536;
const MB = 1024 ** 2;
const UPLOAD = "0180_restore_upload.sql";
/** Its orders are for uploads, so no Hum has it without them. */
const JOBS = "0199_restore_jobs.sql";
const build = () => ({ ...server, version: "1.9" });

async function exported(pool: pg.Pool, madeBy: string) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const chunks: Uint8Array[] = [];
    await writePackage(
      {
        db,
        snapshotAt: new Date(),
        madeBy,
        humVersion: "1.9",
        async progress() {},
      },
      new WritableStream({
        write(b) {
          chunks.push(b);
        },
      }),
    );
    return Buffer.concat(chunks);
  } finally {
    db.release(true);
  }
}

async function checked(source: RestoreSource) {
  const check = await checkRestore(source, build(), limits);
  assert.ok(check.ok);
  return check;
}
const inMemory = (zip: Buffer): RestoreSource => ({
  size: zip.length,
  identity: async () => "memory",
  read: async (offset, length) => zip.subarray(offset, offset + length),
});

/**
 * A clean self-host install with one connection for the loader, and two pools
 * that give up quickly instead of waiting for it: the owner's for reading
 * parts, and the app's.
 */
async function install(t: TestContext) {
  const h = await restoreDatabase();
  const parts = new pg.Pool({
    connectionString: h.url.replace("//hum_app", "//hum_owner"),
    statement_timeout: 5000,
  });
  const app = new pg.Pool({
    connectionString: h.url,
    statement_timeout: 2000,
  });
  t.after(async () => {
    await Promise.all([parts.end(), app.end()]);
    await h.close();
  });
  const uploads = createRestoreUploads({
    pool: app,
    limits: {
      quotaBytes: 64 * MB,
      freeBytes: async () => 64 * MB,
      uploads: 20,
      partBytes: PART,
    },
  });

  async function sent(zip: Buffer, upTo = zip.length) {
    const token = newUploadToken();
    assert.ok((await uploads.start(token, zip.length)).ok);
    for (let at = 0; at < upTo; at += PART)
      assert.ok(
        (await uploads.append(token, at, zip.subarray(at, at + PART))).ok,
      );
    return token;
  }
  async function claim(token: string) {
    const claimed = await uploads.claim(token);
    assert.ok(claimed.ok);
    return claimed.claimId;
  }
  /** One try at a restore, on a connection of its own. */
  async function load(
    input: Pick<RestoreInput, "admin" | "check"> &
      Partial<RestoreInput> & { run?: (loader: pg.PoolClient) => void },
  ) {
    const { run, ...rest } = input;
    const client = await h.owner.connect();
    client.on("error", () => {});
    try {
      await client.query("SET statement_timeout = '20s'");
      run?.(client);
      return await loadRestore({
        restoreId: randomUUID(),
        signal: AbortSignal.timeout(30_000),
        ...rest,
        client,
      });
    } finally {
      client.release(true);
    }
  }
  async function staged() {
    const { rows } = await h.owner.query<{ state: string; parts: number }>(
      `SELECT u.state, (SELECT count(*)::int FROM restore_staging.upload_part
                        WHERE upload_id = u.id) AS parts
       FROM restore_staging.upload u ORDER BY 1, 2`,
    );
    return rows.map((r) => [r.state, r.parts]);
  }
  const organisations = async () =>
    (await h.owner.query("SELECT FROM organisation")).rowCount;
  /** What a transaction holds on the staging tables and their indexes. */
  async function stagingLocks(loader: pg.PoolClient) {
    const { rows } = await loader.query<{ held: string }>(
      `SELECT c.relname || ' ' || l.mode AS held FROM pg_locks l
       JOIN pg_class c ON c.oid = l.relation
       WHERE l.pid = pg_backend_pid() AND c.relnamespace = 'restore_staging'::regnamespace`,
    );
    return rows.map((r) => r.held);
  }
  async function untilReleaseWaits() {
    for (let tries = 0; tries < 300; tries++) {
      const { rowCount } = await h.admin.query(
        `SELECT FROM pg_locks l JOIN pg_stat_activity a USING (pid)
         WHERE l.locktype = 'advisory' AND NOT l.granted AND a.query ~ 'release'`,
      );
      if (rowCount) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail("release did not wait for the restore");
  }
  return {
    h,
    parts,
    uploads,
    sent,
    claim,
    load,
    staged,
    organisations,
    stagingLocks,
    untilReleaseWaits,
  };
}

describe("restoring an uploaded export", { timeout: 120_000 }, () => {
  let dir: string;
  let zip: Buffer;
  let admin: RestoreInput["admin"];
  let passwordHash: string;
  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "hum-upload-load-"));
    const path = join(dir, "export.zip");
    const personId = await fixture(path);
    zip = await readFile(path);
    assert.ok(zip.length > PART * 10);
    passwordHash = await hashPassword("Glintmill red pin 2026!");
    admin = { personId, passwordHash };
  });
  after(() => rm(dir, { recursive: true, force: true }));

  it("reads the claimed file while the restore runs, keeps the app answering, and leaves no part", async (t) => {
    const i = await install(t);
    const token = await i.sent(zip);
    await checked(await i.uploads.source(token));
    const [half, whole] = [await i.sent(zip, PART), await i.sent(zip)];
    const claimId = await i.claim(token);
    const check = await checked(await claimedUploadSource(i.parts, claimId));

    const restoring = { ok: false, error: "restoring" };
    async function answers() {
      const status = await i.uploads.status(token);
      assert.ok(status.ok && status.state === "claimed");
      for (const mine of [token, half, whole]) {
        assert.deepEqual(await i.uploads.stop(mine), restoring);
        assert.deepEqual(await i.uploads.start(mine, zip.length), restoring);
      }
      assert.deepEqual(
        await i.uploads.start(newUploadToken(), zip.length),
        restoring,
      );
      assert.deepEqual(
        await i.uploads.append(half, PART, zip.subarray(PART, 2 * PART)),
        restoring,
      );
      assert.deepEqual(await i.uploads.claim(whole), restoring);
      assert.deepEqual(await i.uploads.claim(token), { ok: true, claimId });
      await i.uploads.sweep();
    }
    const steps: string[] = [];
    let release: Promise<string> | undefined;
    let loader: pg.PoolClient | undefined;
    const restoreId = randomUUID();
    const result = await i.load({
      check,
      admin,
      restoreId,
      run: (client) => {
        loader = client;
      },
      async onProgress(step) {
        steps.push(step);
        assert.ok(loader);
        assert.deepEqual(await i.stagingLocks(loader), [], step);
        if (step !== "stage") await answers();
      },
      async beforeCommit(client) {
        await finishClaimedUpload(client, claimId);
        await answers();
        release = releaseClaimedUpload(i.h.owner, claimId);
        await i.untilReleaseWaits();
      },
    });
    assert.deepEqual(result, {
      ok: true,
      records: check.preview.records,
      files: check.preview.files,
    });
    assert.deepEqual(steps, ["stage", "load", "migrate", "validate", "finish"]);
    assert.equal(await release, "gone");
    assert.equal(await releaseClaimedUpload(i.h.owner, claimId), "gone");
    assert.deepEqual(await i.staged(), [
      ["expired", 0],
      ["expired", 0],
    ]);
    const db = await i.h.owner.connect();
    try {
      assert.ok(await restoreCompleted(db, restoreId));
    } finally {
      db.release();
    }
    assert.deepEqual(await i.uploads.status(token), {
      ok: false,
      error: "already_set_up",
    });

    const { rows } = await i.h.app.query<{ data: Buffer }>(
      `SELECT p.data FROM media_part p JOIN media m ON m.id = p.media_id
       WHERE m.byte_size = $1 ORDER BY p.part_index`,
      [photo.length],
    );
    assert.ok(photo.equals(Buffer.concat(rows.map((r) => r.data))));
    const again = await checked(
      inMemory(await exported(i.h.app, admin.personId)),
    );
    const digest = (of: typeof check, path: string) =>
      of.manifest.files.find((f) => f.path === path)?.sha256;
    for (const table of ["work_order", "location", "document_version", "media"])
      assert.equal(
        digest(again, `records/${table}.jsonl`),
        digest(check, `records/${table}.jsonl`),
        table,
      );
    const picture = check.manifest.files.find(
      (f) => f.sha256 === sha256(photo),
    );
    assert.ok(picture);
    assert.equal(digest(again, picture.path), picture.sha256);
  });

  it("restores an older export, made before there were uploads", async (t) => {
    const old = join(dir, "old");
    await mkdir(old);
    for (const name of migrationFiles())
      if (name !== UPLOAD && name !== JOBS)
        await copyFile(join(migrationsDir, name), join(old, name));
    const earlier = await restoreDatabase(old);
    t.after(() => earlier.close());
    const made = await createAuthService({ pool: earlier.app }).setup({
      organisation: { name: "Mill", units: "metric" },
      admin: {
        name: "Ember West",
        email: "ember@example.test",
        password: PASSWORD,
      },
      site: {
        name: "Mill",
        code: "MILL",
        time_zone: "Europe/Berlin",
        currency: "EUR",
      },
      client: "web",
      device_id: randomUUID(),
    });
    assert.ok(made.ok);
    const personId = made.view.person.id;
    const i = await install(t);
    const claimId = await i.claim(
      await i.sent(await exported(earlier.app, personId)),
    );
    const check = await checked(await claimedUploadSource(i.parts, claimId));
    assert.ok(check.older && !check.manifest.hum.migrations.includes(UPLOAD));
    let loader: pg.PoolClient | undefined;
    const result = await i.load({
      check,
      admin: { personId, passwordHash },
      run: (client) => {
        loader = client;
      },
      async onProgress() {
        assert.ok(loader);
        assert.deepEqual(await i.stagingLocks(loader), []);
      },
      beforeCommit: (client) => finishClaimedUpload(client, claimId),
    });
    assert.ok(result.ok);
    assert.deepEqual(await i.staged(), []);
  });

  it("keeps the file through every way a restore can stop, and restores it in the end", async (t) => {
    const i = await install(t);
    const token = await i.sent(zip);
    const stored = Math.ceil(zip.length / PART);
    let claimId = await i.claim(token);
    async function still(state: string) {
      assert.deepEqual(await i.staged(), [[state, stored]]);
      assert.equal(await i.organisations(), 0);
    }
    async function releasedAndClaimed() {
      assert.equal(await releaseClaimedUpload(i.h.owner, claimId), "released");
      await still("finalized");
      claimId = await i.claim(token);
    }
    const claimedCheck = async () =>
      checked(await claimedUploadSource(i.parts, claimId));

    // It fails after reading parts.
    const full = new Error("no room");
    let check = await claimedCheck();
    await assert.rejects(
      i.load({
        admin,
        check: {
          ...check,
          replay: (consumer) =>
            check.replay({
              ...consumer,
              async file() {
                throw full;
              },
            }),
        },
      }),
      (error) => error === full,
    );
    await still("claimed");
    await releasedAndClaimed();

    // It rolls back after the deletion, with a release already waiting.
    check = await claimedCheck();
    let release: Promise<string> | undefined;
    await assert.rejects(
      i.load({
        admin,
        check,
        async beforeCommit(client) {
          await finishClaimedUpload(client, claimId);
          const { rows } = await client.query(
            "SELECT FROM restore_staging.upload_part",
          );
          assert.equal(rows.length, 0);
          release = releaseClaimedUpload(i.h.owner, claimId);
          await i.untilReleaseWaits();
          throw full;
        },
      }),
      (error) => error === full,
    );
    assert.equal(await release, "released");
    await still("finalized");
    claimId = await i.claim(token);

    // Its connection dies once everything is loaded.
    check = await claimedCheck();
    let pid = 0;
    await assert.rejects(
      i.load({
        admin,
        check,
        run: (client) => {
          pid = (client as unknown as { processID: number }).processID;
        },
        async onProgress(step) {
          if (step === "validate")
            await i.h.admin.query("SELECT pg_terminate_backend($1)", [pid]);
        },
      }),
    );
    await releasedAndClaimed();

    // The claim was released before the restore got to its end.
    check = await checked(await i.uploads.source(token));
    assert.equal(await releaseClaimedUpload(i.h.owner, claimId), "released");
    await assert.rejects(
      i.load({
        admin,
        check,
        beforeCommit: (client) => finishClaimedUpload(client, claimId),
      }),
      { reason: "unknown" },
    );
    await still("finalized");

    claimId = await i.claim(token);
    for (const end of ["finish", "release"])
      await assert.rejects(
        i.h.app.query(`SELECT restore_staging.${end}($1)`, [claimId]),
        { code: "42501" },
      );
    await still("claimed");
    const result = await i.load({
      admin,
      check: await claimedCheck(),
      beforeCommit: (client) => finishClaimedUpload(client, claimId),
    });
    assert.ok(result.ok);
    assert.deepEqual(await i.staged(), []);
    assert.equal(await i.organisations(), 1);
  });
});
