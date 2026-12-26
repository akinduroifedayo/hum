import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  createRecord,
  migrate,
  migrationsDir,
  updateRecord,
  withActor,
} from "@hum/db";
import { dropDatabase, freshDatabase } from "@hum/db/testing";
import pg from "pg";
import { createAuthService, hashToken } from "../src/auth.ts";
import { writePackage } from "../src/full-export-build.ts";
import { checkRestore } from "../src/restore-reader.ts";
import {
  claimedUploadSource,
  createRestoreUploads,
  finishClaimedUpload,
  newUploadToken,
  releaseClaimedUpload,
  type UploadLimits,
} from "../src/restore-upload.ts";
import { sha256 } from "./full-export-package.ts";
import { PASSWORD, startSyncHarness } from "./sync-harness.ts";

const PART = 65536;
const MB = 1024 ** 2;
const SETUP_LOCK = 6_400_064;
const photo = randomBytes(PART * 20 + 13);
const stagedElsewhere = hashToken(newUploadToken());
const budget = {
  metadataBytes: 8 * MB,
  entries: 10_000,
  expandedBytes: 128 * MB,
  indexedRows: 10_000,
  lineBytes: 2 * MB,
};

/** A full export by the real exporter, of an install with an upload in staging. */
async function fullExport() {
  const h = await startSyncHarness();
  try {
    const site_id = (await h.createSite("Tinmill", [h.admin], ["Admin"])).id;
    await withActor(h.pool, h.admin, async (tx) => {
      const location = await createRecord(tx, "location", {
        site_id,
        name: "Press room",
        code: "P",
      });
      const order = await createRecord(tx, "work_order", {
        site_id,
        location_id: location.id,
        title: "Check pin",
        work_type: "inspection",
        urgency: "normal",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(),
      });
      const pieces = Array.from(
        { length: Math.ceil(photo.length / PART) },
        (_, i) => photo.subarray(i * PART, (i + 1) * PART),
      );
      const media = await createRecord(tx, "media", {
        id: randomUUID(),
        site_id,
        work_order_id: order.id,
        kind: "photo",
        mime_type: "image/jpeg",
        byte_size: photo.length,
        part_size: PART,
        part_count: pieces.length,
        digest: sha256(
          Buffer.concat(pieces.map((b) => Buffer.from(sha256(b), "hex"))),
        ),
      });
      for (const [part_index, data] of pieces.entries())
        await createRecord(tx, "media_part", {
          site_id,
          media_id: media.id,
          part_index,
          byte_size: data.length,
          sha256: sha256(data),
          data,
        });
      await updateRecord(tx, "media", media.id, { verified_at: new Date() });
    });
    await h.pool.query(
      `INSERT INTO restore_staging.upload (token_hash, byte_size, part_bytes, expires_at)
       VALUES ($1, 9, 65536, now())`,
      [stagedElsewhere],
    );
    const db = await h.pool.connect();
    try {
      await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const { rows } = await db.query<{ name: string }>(
        "SELECT name FROM schema_migration",
      );
      const chunks: Uint8Array[] = [];
      await writePackage(
        {
          db,
          snapshotAt: new Date(),
          madeBy: h.admin,
          humVersion: "1.9",
          async progress() {},
        },
        new WritableStream({
          write(b) {
            chunks.push(b);
          },
        }),
      );
      return {
        zip: Buffer.concat(chunks),
        build: { version: "1.9", migrations: rows.map((r) => r.name) },
      };
    } finally {
      db.release(true);
    }
  } finally {
    await h.close();
  }
}

describe("restore uploads", () => {
  let made: Awaited<ReturnType<typeof fullExport>>;
  let zip: Buffer;
  /** As `deploy/self-host/compose.yml` sets them up: neither is a superuser. */
  let owner: pg.Pool;
  let app: pg.Pool;
  let close = async () => {};

  before(async () => {
    const server = await freshDatabase();
    const suffix = randomBytes(6).toString("hex");
    const name = `hum_restore_${suffix}`;
    const roles = [`hum_owner_${suffix}`, `hum_app_${suffix}_restore`];
    const login = (role: string | undefined) => {
      const url = new URL(server.pool.options.connectionString ?? "");
      url.pathname = `/${name}`;
      if (role) {
        url.username = role;
        url.password = suffix;
      }
      return new pg.Pool({ connectionString: url.toString() });
    };
    for (const role of roles)
      await server.pool.query(
        `CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${suffix}'`,
      );
    await server.pool.query(`CREATE DATABASE ${name} OWNER ${roles[0]}`);
    const root = login(undefined);
    await root.query(`
      REVOKE CREATE ON SCHEMA public FROM PUBLIC;
      GRANT USAGE, CREATE ON SCHEMA public TO ${roles[0]};
      GRANT USAGE ON SCHEMA public TO ${roles[1]};
      ALTER DEFAULT PRIVILEGES FOR ROLE ${roles[0]} IN SCHEMA public
        GRANT SELECT, INSERT, UPDATE ON TABLES TO ${roles[1]};
      ALTER DEFAULT PRIVILEGES FOR ROLE ${roles[0]} IN SCHEMA public
        GRANT USAGE, SELECT ON SEQUENCES TO ${roles[1]}`);
    await root.end();
    owner = login(roles[0]);
    app = login(roles[1]);
    close = async () => {
      await app.end();
      await owner.end();
      await dropDatabase(server.pool, name);
      await server.pool.query(`DROP ROLE ${roles.join(", ")}`);
      await server.close();
    };
    [made] = await Promise.all([fullExport(), migrate(owner)]);
    zip = made.zip;
    assert.ok(zip.length > photo.length);
  });
  after(() => close());
  beforeEach(async () => {
    await owner.query(
      "TRUNCATE restore_staging.upload_part, restore_staging.upload",
    );
  });

  const roomy: UploadLimits = {
    quotaBytes: 64 * MB,
    freeBytes: async () => 64 * MB,
    uploads: 20,
    partBytes: PART,
  };
  const service = (limits: Partial<UploadLimits> = {}, pool = app) =>
    createRestoreUploads({ pool, limits: { ...roomy, ...limits } });
  const part = (index: number) =>
    zip.subarray(index * PART, (index + 1) * PART);
  const parts = () => Math.ceil(zip.length / PART);

  async function sent(uploads = service(), upTo = parts()) {
    const token = newUploadToken();
    assert.ok((await uploads.start(token, zip.length)).ok);
    for (let i = 0; i < upTo; i++)
      assert.ok((await uploads.append(token, i * PART, part(i))).ok);
    return token;
  }
  async function staged() {
    const { rows } = await owner.query<{ state: string; parts: number }>(
      `SELECT u.state, count(p.upload_id)::int AS parts
       FROM restore_staging.upload u
       LEFT JOIN restore_staging.upload_part p ON p.upload_id = u.id
       GROUP BY u.id ORDER BY u.state`,
    );
    return rows.map((r) => [r.state, r.parts]);
  }
  const lapse = (token: string) =>
    owner.query(
      "UPDATE restore_staging.upload SET expires_at = now() WHERE token_hash = $1",
      [hashToken(token)],
    );
  async function waitsForLock(count: number) {
    for (let tries = 0; tries < 500; tries++) {
      const { rows } = await owner.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_locks
         WHERE NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
      );
      if (rows[0]?.n === count) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail("nothing waited for the lock");
  }
  /** Runs `race` while another session holds the setup lock, then `meanwhile`. */
  async function behindSetupLock<T>(
    race: () => Promise<T>[],
    meanwhile: () => Promise<unknown> = async () => {},
  ) {
    const db = await owner.connect();
    let done = false;
    try {
      await db.query("BEGIN");
      await db.query("SELECT pg_advisory_xact_lock($1)", [SETUP_LOCK]);
      const racing = race();
      await waitsForLock(racing.length);
      await meanwhile();
      await db.query("COMMIT");
      done = true;
      return await Promise.all(racing);
    } finally {
      db.release(!done);
    }
  }

  it("checks and replays a real export from staging, with the app's login", async () => {
    const uploads = service();
    const token = await sent(uploads);
    const source = await uploads.source(token);
    const longest = { bytes: 0 };
    const checked = await checkRestore(
      {
        ...source,
        read(offset, length) {
          longest.bytes = Math.max(longest.bytes, length);
          return source.read(offset, length);
        },
      },
      made.build,
      budget,
    );
    assert.ok(checked.ok);
    assert.deepEqual(checked.preview.sites.sort(), ["Home Plant", "Tinmill"]);
    assert.equal(checked.preview.files, 1);
    const back: Uint8Array[] = [];
    const tables = new Set<string>();
    assert.deepEqual(
      await checked.replay({
        async record(table) {
          tables.add(table);
        },
        async file(_, chunk) {
          back.push(chunk.slice());
        },
      }),
      { ok: true },
    );
    assert.ok(Buffer.concat(back).equals(photo));
    assert.ok(tables.has("work_order"));
    assert.ok(longest.bytes < zip.length / 2, `${longest.bytes} at once`);
  });

  it("reads any range exactly, a part at a time, and nothing outside the file", async () => {
    const uploads = service();
    const token = await sent(uploads);
    const asked: number[] = [];
    const counted = service(
      {},
      new Proxy(app, {
        get(pool, key) {
          if (key !== "query") return Reflect.get(pool, key, pool);
          return async (sql: string, values: unknown[]) => {
            const result = await pool.query(sql, values);
            const bytes = Object.values(result.rows[0] ?? {})[0];
            if (Buffer.isBuffer(bytes)) asked.push(bytes.length);
            return result;
          };
        },
      }),
    );
    const source = await counted.source(token);
    assert.equal(source.size, zip.length);
    for (const [from, length, pieces] of [
      [0, 1, 1],
      [PART - 1, 2, 2],
      [PART, PART, 1],
      [PART + 7, PART * 2, 3],
      [zip.length - 1, 1, 1],
      [zip.length, 0, 0],
      [0, zip.length, parts()],
    ] as const) {
      asked.length = 0;
      const bytes = await source.read(from, length);
      assert.ok(zip.subarray(from, from + length).equals(bytes));
      assert.equal(asked.length, pieces);
      assert.ok(asked.every((n) => n <= PART));
    }
    await assert.rejects(source.read(zip.length - 1, 2), RangeError);
    await assert.rejects(source.read(-1, 2), RangeError);
  });

  it("keeps its offset and identity through a lost connection and a restart", async () => {
    const token = await sent(service(), 2);
    const before = new pg.Pool(app.options);
    before.on("error", () => {});
    const gone = await before.connect();
    gone.on("error", () => {});
    await gone.query("BEGIN");
    const { rows } = await gone.query<{ pid: number }>(
      "SELECT pg_backend_pid() AS pid, hum_append_restore_upload($1, $2, $3)",
      [hashToken(token), 2 * PART, part(2)],
    );
    await app.query("SELECT pg_terminate_backend($1)", [rows[0]?.pid]);
    gone.release(true);
    await before.end();

    const uploads = service({}, app);
    const status = await uploads.status(token);
    assert.ok(status.ok);
    assert.equal(status.received, 2 * PART);
    for (let i = 2; i < parts(); i++)
      assert.ok((await uploads.append(token, i * PART, part(i))).ok);
    const first = await (await uploads.source(token)).identity();
    const sameBytes = await uploads.source(await sent(uploads));
    assert.notEqual(await sameBytes.identity(), first);
    const again = new pg.Pool(app.options);
    try {
      const source = await service({}, again).source(token);
      assert.equal(await source.identity(), first);
      const claimed = await uploads.claim(token);
      assert.ok(claimed.ok);
      assert.equal(await source.identity(), first);
      const loader = await claimedUploadSource(owner, claimed.claimId);
      assert.equal(await loader.identity(), first);
      assert.ok(zip.equals(await loader.read(0, zip.length)));
    } finally {
      await again.end();
    }
  });

  it("answers a repeated start or part as before, and refuses a changed one", async () => {
    const uploads = service();
    const token = newUploadToken();
    const started = await uploads.start(token, zip.length);
    assert.deepEqual(await uploads.start(token, zip.length), started);
    assert.deepEqual(await uploads.start(token, zip.length + 1), {
      ok: false,
      error: "conflict",
    });
    assert.deepEqual(await uploads.append(token, PART, part(1)), {
      ok: false,
      error: "offset",
      received: 0,
    });
    assert.ok((await uploads.append(token, 0, part(0))).ok);
    const twice = await uploads.append(token, 0, part(0));
    assert.ok(twice.ok);
    assert.equal(twice.received, PART);
    assert.deepEqual(await uploads.append(token, 0, part(1)), {
      ok: false,
      error: "conflict",
    });
    for (const [at, bytes] of [
      [PART, part(1).subarray(1)],
      [PART + 1, part(1)],
      [PART, Buffer.concat([part(1), Buffer.from([0])])],
      [zip.length, Buffer.alloc(0)],
      [-PART, part(0)],
    ] as const)
      assert.deepEqual(await uploads.append(token, at, bytes), {
        ok: false,
        error: "invalid",
      });
    for (let i = 1; i < parts(); i++)
      await uploads.append(token, i * PART, part(i));
    const last = (parts() - 1) * PART;
    const lost = await uploads.append(token, last, part(parts() - 1));
    assert.ok(lost.ok);
    assert.equal(lost.state, "finalized");
    const other = Buffer.from(part(parts() - 1));
    other[0] = (other[0] ?? 0) ^ 1;
    assert.deepEqual(await uploads.append(token, last, other), {
      ok: false,
      error: "conflict",
    });
    assert.ok(
      zip.equals(await (await uploads.source(token)).read(0, zip.length)),
    );
  });

  it("stores one of several parallel tries at a part", async () => {
    const uploads = service();
    const token = await sent(uploads, 0);
    const changed = Buffer.from(part(0));
    changed[9] = (changed[9] ?? 0) ^ 1;
    const answers = await behindSetupLock(() => [
      ...Array.from({ length: 4 }, () => uploads.append(token, 0, part(0))),
      uploads.append(token, 0, changed),
    ]);
    const kept = answers.filter((a) => a.ok);
    assert.ok(kept.length === 4 || kept.length === 1, `${kept.length} kept`);
    for (const a of answers)
      if (a.ok) assert.equal(a.received, PART);
      else assert.equal(a.error, "conflict");
    assert.deepEqual(await staged(), [["accepting", 1]]);
  });

  it("shows another browser nothing, and keeps only the token's hash", async () => {
    const uploads = service();
    const token = await sent(uploads);
    const stranger = newUploadToken();
    const { rows } = await owner.query<{ id: string; row: string }>(
      "SELECT id::text, to_jsonb(u)::text AS row FROM restore_staging.upload u",
    );
    assert.ok(!rows[0]?.row.includes(token));
    for (const guess of [stranger, rows[0]?.id ?? "", hashToken(token), ""]) {
      const unknown = { ok: false, error: "unknown" };
      assert.deepEqual(await uploads.status(guess), unknown);
      assert.deepEqual(await uploads.append(guess, 0, part(0)), unknown);
      assert.deepEqual(await uploads.stop(guess), unknown);
      assert.deepEqual(await uploads.claim(guess), unknown);
      await assert.rejects(uploads.source(guess), { reason: "unknown" });
    }
    const theirs = await uploads.start(stranger, zip.length);
    assert.ok(theirs.ok);
    assert.equal(theirs.received, 0);
    assert.deepEqual(Object.keys(theirs).sort(), [
      "expiresAt",
      "ok",
      "partBytes",
      "received",
      "size",
      "state",
    ]);
    assert.ok((await uploads.stop(stranger)).ok);
    assert.ok((await uploads.source(token)).size);
  });

  it("gives the app's role the functions and nothing else", async () => {
    const token = await sent(service(), 1);
    for (const sql of [
      "SELECT * FROM restore_staging.upload",
      "SELECT data FROM restore_staging.upload_part",
      "UPDATE restore_staging.upload SET state = 'claimed'",
      "DELETE FROM restore_staging.upload_part",
      "CREATE TABLE restore_staging.mine (id int)",
      "SELECT restore_staging.closed()",
      `SELECT restore_staging.piece('${randomUUID()}', 0, 1)`,
      `SELECT restore_staging.finish('${randomUUID()}')`,
      `SELECT restore_staging.release('${randomUUID()}')`,
    ])
      await assert.rejects(app.query(sql), { code: "42501" }, sql);
    const { rows } = await owner.query<{ outside: number }>(
      `SELECT (SELECT count(*) FROM audit_entry) + (SELECT count(*) FROM sync_change)
         + (SELECT count(*) FROM hum_event) AS outside`,
    );
    assert.equal(Number(rows[0]?.outside), 0);
    assert.ok((await service().stop(token)).ok);
  });

  it("keeps staging out of a full export", async () => {
    const checked = await checkRestore(
      await service().source(await sent()),
      made.build,
      budget,
    );
    assert.ok(checked.ok);
    for (const name of [
      ...Object.keys(checked.manifest.records),
      ...Object.keys(checked.manifest.left_out),
    ])
      assert.doesNotMatch(name, /restore|staging|upload/);
    let lines = "";
    await checked.replay({
      async record(_, line) {
        lines += line;
      },
      async file() {},
    });
    assert.ok(lines.includes("Press room") && !lines.includes(stagedElsewhere));
  });

  it("neither reads nor claims an unfinished file", async () => {
    const uploads = service();
    const token = await sent(uploads, parts() - 1);
    assert.deepEqual(await uploads.claim(token), {
      ok: false,
      error: "incomplete",
    });
    await assert.rejects(uploads.source(token), { reason: "incomplete" });
  });

  it("ends a stopped upload for good, and Change starts another", async () => {
    const uploads = service();
    const token = await sent(uploads);
    const source = await uploads.source(token);
    assert.ok((await uploads.stop(token)).ok);
    assert.ok((await uploads.stop(token)).ok);
    const stopped = { ok: false, error: "stopped" };
    assert.deepEqual(await uploads.status(token), stopped);
    assert.deepEqual(await uploads.start(token, zip.length), stopped);
    assert.deepEqual(await uploads.append(token, 0, part(0)), stopped);
    assert.deepEqual(await uploads.claim(token), stopped);
    await assert.rejects(source.read(0, 1), { reason: "stopped" });
    await assert.rejects(source.identity(), { reason: "stopped" });
    assert.deepEqual(await staged(), [["stopped", 0]]);
    await sent(uploads);
    assert.deepEqual(await staged(), [
      ["finalized", parts()],
      ["stopped", 0],
    ]);
  });

  it("settles Stop against claim and against a part one way only", async () => {
    const uploads = service();
    const seen = new Set<string>();
    for (let round = 0; round < 12; round++) {
      const token = await sent(uploads);
      const [stopped, claimed] = await Promise.all(
        round % 2
          ? [uploads.stop(token), uploads.claim(token)]
          : [
              new Promise((r) => setTimeout(r, round)).then(() =>
                uploads.stop(token),
              ),
              uploads.claim(token),
            ],
      );
      assert.notEqual(stopped.ok, claimed.ok);
      seen.add(stopped.ok ? "stop" : "claim");
      assert.deepEqual(await staged(), [
        stopped.ok ? ["stopped", 0] : ["claimed", parts()],
      ]);
      await owner.query(
        "TRUNCATE restore_staging.upload_part, restore_staging.upload",
      );
    }
    const token = await sent(uploads, 1);
    const [late] = await behindSetupLock(
      () => [uploads.append(token, PART, part(1))],
      () => uploads.stop(token),
    );
    assert.deepEqual(late, { ok: false, error: "stopped" });
    assert.deepEqual(await staged(), [["stopped", 0]]);
  });

  it("hands a finished file to one restore, which nothing here can touch", async () => {
    const uploads = service();
    const [mine, theirs] = [await sent(uploads), await sent(uploads)];
    const claims = await behindSetupLock(() => [
      uploads.claim(mine),
      uploads.claim(theirs),
    ]);
    assert.deepEqual(claims.map((c) => (c.ok ? "ok" : c.error)).sort(), [
      "ok",
      "restoring",
    ]);
    const winner = claims[0]?.ok ? mine : theirs;
    const loser = claims[0]?.ok ? theirs : mine;
    const claimed = claims.find((c) => c.ok);
    assert.deepEqual(await uploads.claim(winner), claimed);
    const restoring = { ok: false, error: "restoring" };
    assert.deepEqual(await uploads.stop(winner), restoring);
    assert.deepEqual(await uploads.start(newUploadToken(), 9), restoring);
    assert.deepEqual(await uploads.append(winner, 0, part(0)), restoring);
    await lapse(winner);
    await lapse(loser);
    await uploads.sweep();
    assert.deepEqual(await staged(), [
      ["claimed", parts()],
      ["expired", 0],
    ]);
    assert.ok(
      zip.equals(await (await uploads.source(winner)).read(0, zip.length)),
    );
  });

  async function claimed(uploads = service()) {
    const token = await sent(uploads);
    const claim = await uploads.claim(token);
    assert.ok(claim.ok);
    return { uploads, token, claimId: claim.claimId };
  }

  it("lets only the owner end a claim, by any route", async () => {
    const { claimId } = await claimed();
    for (const end of ["finish", "release"])
      await assert.rejects(
        app.query(`SELECT restore_staging.${end}($1)`, [claimId]),
        { code: "42501" },
      );
    const { rows } = await owner.query<{ calls: string }>(
      `SELECT p.proname AS calls FROM pg_proc p
       WHERE p.pronamespace = 'public'::regnamespace
         AND p.prosrc ~ 'restore_staging\\.(finish|release)'`,
    );
    assert.deepEqual(rows, []);
    const granted = await owner.query(
      `SELECT FROM pg_proc p, aclexplode(p.proacl) a
       WHERE p.pronamespace = 'restore_staging'::regnamespace AND a.grantee <> p.proowner`,
    );
    assert.equal(granted.rowCount, 0);
    assert.deepEqual(await staged(), [["claimed", parts()]]);
  });

  it("gives a released file back for another 24 hours, and an old release can't end a newer claim", async () => {
    const { uploads, token, claimId } = await claimed();
    await lapse(token);
    assert.equal(await releaseClaimedUpload(owner, claimId), "released");
    const status = await uploads.status(token);
    assert.ok(status.ok && status.state === "finalized");
    const left = Date.parse(status.expiresAt) - Date.now();
    assert.ok(left > 23 * 3_600_000 && left <= 24 * 3_600_000 + 60_000);
    assert.equal(await releaseClaimedUpload(owner, claimId), "released");
    assert.deepEqual(await uploads.status(token), status);

    const again = await uploads.claim(token);
    assert.ok(again.ok);
    assert.notEqual(again.claimId, claimId);
    assert.equal(await releaseClaimedUpload(owner, claimId), "gone");
    const db = await owner.connect();
    try {
      await assert.rejects(finishClaimedUpload(db, claimId), {
        reason: "unknown",
      });
    } finally {
      db.release();
    }
    await assert.rejects(claimedUploadSource(owner, claimId), {
      reason: "unknown",
    });
    assert.deepEqual(await staged(), [["claimed", parts()]]);

    assert.equal(await releaseClaimedUpload(owner, again.claimId), "released");
    assert.ok((await uploads.stop(token)).ok);
    assert.equal(await releaseClaimedUpload(owner, again.claimId), "released");
    assert.deepEqual(await staged(), [["stopped", 0]]);
  });

  it("runs again in one transaction beside a reader, with no lock and no change in staging", async () => {
    const { claimId } = await claimed();
    const sql = await readFile(
      join(migrationsDir, "0180_restore_upload.sql"),
      "utf8",
    );
    const reader = await owner.connect();
    const db = await owner.connect();
    try {
      await reader.query("BEGIN; SET LOCAL statement_timeout = '5s'");
      const read = () =>
        reader.query("SELECT count(data) FROM restore_staging.upload_part");
      await read();
      await db.query("BEGIN; SET LOCAL lock_timeout = '3s'");
      await db.query("CREATE SCHEMA replay; SET LOCAL search_path = replay");
      await db.query(sql);
      const { rows } = await db.query(
        `SELECT
           (SELECT count(*)::int FROM pg_proc
            WHERE pronamespace = 'replay'::regnamespace) AS functions,
           (SELECT coalesce(json_agg(c.relname || ' ' || l.mode), '[]') FROM pg_locks l
            JOIN pg_class c ON c.oid = l.relation
            WHERE l.pid = pg_backend_pid() AND (c.relnamespace = 'restore_staging'::regnamespace
              OR c.oid IN (SELECT reltoastrelid FROM pg_class
                           WHERE relnamespace = 'restore_staging'::regnamespace))) AS locks,
           (SELECT count(*)::int FROM (
              SELECT xmin FROM pg_class WHERE relnamespace = 'restore_staging'::regnamespace
              UNION ALL
              SELECT xmin FROM pg_proc WHERE pronamespace = 'restore_staging'::regnamespace
            ) o WHERE o.xmin = pg_current_xact_id()::xid) AS changed`,
      );
      assert.deepEqual(rows, [{ functions: 8, locks: [], changed: 0 }]);
      await read();
      assert.ok(
        zip.equals(
          await (await claimedUploadSource(owner, claimId)).read(0, zip.length),
        ),
      );
    } finally {
      await db.query("ROLLBACK");
      await reader.query("ROLLBACK");
      db.release();
      reader.release();
    }
  });

  it("undoes a claim when the caller's transaction rolls back", async () => {
    const uploads = service();
    const token = await sent(uploads);
    const db = await app.connect();
    try {
      await db.query("BEGIN");
      assert.ok((await uploads.claim(token, db)).ok);
      await db.query("ROLLBACK");
    } finally {
      db.release();
    }
    const status = await uploads.status(token);
    assert.ok(status.ok);
    assert.equal(status.state, "finalized");
  });

  it("expires a file left for 24 hours, swept or not, and forgets it a day later", async () => {
    const uploads = service();
    const [half, whole] = [await sent(uploads, 1), await sent(uploads)];
    const { rows } = await owner.query<{ hours: number }>(
      `SELECT round(extract(epoch FROM expires_at - now()) / 3600)::int AS hours
       FROM restore_staging.upload`,
    );
    assert.deepEqual(
      rows.map((r) => r.hours),
      [24, 24],
    );
    const source = await uploads.source(whole);
    await lapse(half);
    await lapse(whole);
    const expired = { ok: false, error: "expired" };
    const refusals = async () => {
      assert.deepEqual(await uploads.status(half), expired);
      assert.deepEqual(await uploads.append(half, PART, part(1)), expired);
      assert.deepEqual(await uploads.claim(whole), expired);
      await assert.rejects(source.read(0, 1), { reason: "expired" });
    };
    await refusals();
    await uploads.sweep();
    assert.deepEqual(await staged(), [
      ["expired", 0],
      ["expired", 0],
    ]);
    await refusals();
    await lapse(half);
    await lapse(whole);
    await uploads.sweep();
    assert.deepEqual(await staged(), []);
  });

  it("reserves room for the whole of every file before it takes a byte", async () => {
    const noRoom = { ok: false, error: "no_room" };
    const two = 5 * MB;
    const big = 2 * MB;
    for (const limits of [
      { quotaBytes: two + MB },
      { freeBytes: async () => two + MB },
    ]) {
      const uploads = service(limits);
      const token = newUploadToken();
      assert.ok((await uploads.start(token, big)).ok);
      assert.ok((await uploads.start(newUploadToken(), big)).ok);
      assert.deepEqual(await uploads.start(newUploadToken(), big), noRoom);
      assert.ok((await uploads.stop(token)).ok);
      assert.ok((await uploads.start(newUploadToken(), big)).ok);
      await owner.query(
        "TRUNCATE restore_staging.upload_part, restore_staging.upload",
      );
    }
    const few = service({ uploads: 2 });
    for (let i = 0; i < 2; i++) {
      const token = newUploadToken();
      assert.ok((await few.start(token, 9)).ok);
      assert.ok((await few.stop(token)).ok);
    }
    assert.deepEqual(await few.start(newUploadToken(), 9), noRoom);
    for (const size of [0, -1, 1.5, Number.NaN, 2 ** 53])
      assert.deepEqual(await few.start(newUploadToken(), size), {
        ok: false,
        error: "invalid",
      });
  });

  it("starts two at once only when there is room for both", async () => {
    const uploads = service({ quotaBytes: 4 * MB });
    const answers = await behindSetupLock(() => [
      uploads.start(newUploadToken(), 2 * MB),
      uploads.start(newUploadToken(), 2 * MB),
    ]);
    assert.deepEqual(answers.map((a) => a.ok).sort(), [false, true]);
  });

  it("never outgrows its quota on disk, however often a file is changed", async () => {
    const file = randomBytes(8 * MB + 5);
    const quotaBytes = 10 * MB;
    const uploads = service({ quotaBytes });
    for (let round = 0; round < 3; round++) {
      const token = newUploadToken();
      assert.ok((await uploads.start(token, file.length)).ok);
      for (let at = 0; at < file.length; at += PART)
        assert.ok(
          (await uploads.append(token, at, file.subarray(at, at + PART))).ok,
        );
      const { rows } = await owner.query<{ bytes: string }>(
        "SELECT pg_total_relation_size('restore_staging.upload_part')::text AS bytes",
      );
      const used = Number(rows[0]?.bytes);
      assert.ok(used > file.length && used <= quotaBytes, `${used} bytes`);
      assert.ok((await uploads.stop(token)).ok);
    }
  });

  describe("on a disk that is only just big enough", () => {
    const file = randomBytes(4 * MB + 5);
    /** What restore_staging.room() reserves, and the empty tables. */
    const roomFor = (files: number) =>
      Math.ceil((files * file.length * 17) / 16) + MB + MB / 4;
    /** A real disk: deleted parts take room until the table's file shrinks. */
    const disk = (capacity: number) => async () => {
      const { rows } = await owner.query<{ used: string }>(
        "SELECT pg_total_relation_size('restore_staging.upload_part')::text AS used",
      );
      return capacity - Number(rows[0]?.used);
    };
    async function send(uploads: ReturnType<typeof service>, upTo: number) {
      const token = newUploadToken();
      assert.ok((await uploads.start(token, file.length)).ok);
      for (let at = 0; at < upTo; at += PART)
        assert.ok(
          (await uploads.append(token, at, file.subarray(at, at + PART))).ok,
        );
      return token;
    }

    for (const end of ["stopped", "expired"])
      it(`takes the same file again the first time once one is ${end}`, async () => {
        const uploads = service({ freeBytes: disk(roomFor(1)) });
        const token = await send(uploads, file.length);
        if (end === "stopped") assert.ok((await uploads.stop(token)).ok);
        else await lapse(token);
        const again = await uploads.start(newUploadToken(), file.length);
        assert.ok(again.ok, JSON.stringify(again));
      });

    for (const [limit, limits] of [
      ["free space", { freeBytes: disk(roomFor(2)) }],
      ["quota", { quotaBytes: roomFor(2) }],
    ] as const)
      it(`keeps another browser's room, by ${limit}`, async () => {
        const uploads = service(limits);
        const noRoom = { ok: false, error: "no_room" };
        const theirs = await send(uploads, 0);
        // Nothing of theirs is stored yet, so the deleted parts' room comes
        // back, but not the room their file still needs.
        await uploads.stop(await send(uploads, file.length));
        const mine = await send(uploads, file.length);
        assert.deepEqual(
          await uploads.start(newUploadToken(), file.length),
          noRoom,
        );
        // With a part of theirs stored, deleted parts still fill the disk.
        assert.ok((await uploads.append(theirs, 0, file.subarray(0, PART))).ok);
        assert.ok((await uploads.stop(mine)).ok);
        assert.deepEqual(
          await uploads.start(newUploadToken(), file.length),
          noRoom,
        );
        assert.ok((await uploads.status(theirs)).ok);
      });
  });

  // Last: this install is set up from here on.
  it("refuses everything once someone sets the server up, even midway", async () => {
    const uploads = service();
    const [half, whole] = [await sent(uploads, 1), await sent(uploads)];
    const source = await uploads.source(whole);
    const auth = createAuthService({ pool: app });
    const db = await owner.connect();
    let setup: ReturnType<typeof auth.setup>;
    let late: Promise<unknown>[];
    let done = false;
    try {
      await db.query("BEGIN");
      await db.query("SELECT pg_advisory_xact_lock($1)", [SETUP_LOCK]);
      setup = auth.setup({
        organisation: { name: "Tinmill Foods", units: "metric" },
        admin: {
          name: "Ada Cole",
          email: "ada@example.com",
          password: PASSWORD,
        },
        site: {
          name: "North",
          code: "NOR",
          time_zone: "Etc/UTC",
          currency: "USD",
        },
        client: "web",
        device_id: randomUUID(),
      });
      await waitsForLock(1);
      // Behind first run in the queue, so each sees what it committed.
      late = [
        uploads.append(half, PART, part(1)),
        uploads.start(newUploadToken(), 9),
        uploads.claim(whole),
      ];
      await waitsForLock(4);
      await db.query("COMMIT");
      done = true;
    } finally {
      db.release(!done);
    }
    assert.ok((await setup).ok);
    const refused = { ok: false, error: "already_set_up" };
    for (const answer of late) assert.deepEqual(await answer, refused);
    assert.deepEqual(await uploads.status(whole), refused);
    await assert.rejects(source.identity(), { reason: "already_set_up" });
    assert.deepEqual(await staged(), [
      ["accepting", 1],
      ["finalized", parts()],
    ]);
    await uploads.sweep();
    assert.deepEqual(await staged(), [
      ["expired", 0],
      ["expired", 0],
    ]);
  });
});
