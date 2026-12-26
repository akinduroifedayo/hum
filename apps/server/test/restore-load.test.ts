import assert from "node:assert/strict";
import { test } from "node:test";
import { restoreDatabase } from "./restore-db.ts";

test("the self-host login can read but cannot forge a restore marker", async (t) => {
  const h = await restoreDatabase();
  t.after(() => h.close());
  assert.equal(
    (await h.app.query("SELECT * FROM restore_completion")).rowCount,
    0,
  );
  await assert.rejects(
    h.app.query("INSERT INTO restore_completion DEFAULT VALUES"),
    { code: "42501" },
  );
  await assert.rejects(h.owner.query("SET session_replication_role=replica"), {
    code: "42501",
  });
  await assert.rejects(
    h.owner.query("ALTER TABLE person DISABLE TRIGGER ALL"),
    { code: "42501" },
  );
});

import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { createRecord, migrate, withActor } from "@hum/db";
import type { Pool } from "pg";
import { createAuthService } from "../src/auth.ts";
import { databaseLoginProblem } from "../src/database-login.ts";
import { writePackage } from "../src/full-export-build.ts";
import { hashPassword } from "../src/passwords.ts";
import {
  loadRestore,
  type RestoreInput,
  restoreCompleted,
} from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { fixture, limits, server } from "./restore-fixture.ts";
import { PASSWORD } from "./sync-harness.ts";

async function exported(pool: Pool, admin: string, path: string) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const chunks: Uint8Array[] = [];
    await writePackage(
      {
        db,
        snapshotAt: new Date(),
        madeBy: admin,
        humVersion: "1.9",
        async progress() {},
      },
      new WritableStream({
        write(b) {
          chunks.push(b);
        },
      }),
    );
    await writeFile(path, Buffer.concat(chunks));
  } finally {
    db.release(true);
  }
  const check = await checkRestore(path, server, limits);
  assert.ok(check.ok);
  return check;
}

describe("owner restore", () => {
  let dir: string, source: string;
  let args: Omit<RestoreInput, "client">;
  const password = "Glintmill red pin 2026!";
  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "hum-load-"));
    source = join(dir, "export.zip");
    const personId = await fixture(source);
    const check = await checkRestore(source, server, limits);
    assert.ok(check.ok);
    args = {
      check,
      restoreId: randomUUID(),
      admin: { personId, passwordHash: await hashPassword(password) },
    };
  });
  after(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  it("hands the same app connection a quiet restore, including a named statement", async (t) => {
    const h = await restoreDatabase();
    const client = await h.owner.connect(),
      app = await h.app.connect();
    t.after(async () => {
      client.release();
      app.release();
      await h.close();
    });
    const epoch = async () =>
      (await app.query({ name: "epoch", text: "SELECT id FROM sync_epoch" }))
        .rows[0].id;
    const first = await epoch();
    const result = await loadRestore({
      ...args,
      client,
      beforeCommit: async () => {
        assert.equal(await epoch(), first);
        assert.equal((await app.query("SELECT FROM organisation")).rowCount, 0);
      },
    });
    assert.deepEqual(result, {
      ok: true,
      records: args.check.preview.records,
      files: 4,
    });
    assert.notEqual(await epoch(), first);
    assert.ok(await restoreCompleted(app, args.restoreId));
    assert.equal(await databaseLoginProblem(h.app), null);
    assert.deepEqual(await migrate(h.owner), []);
    const again = await exported(
      h.app,
      args.admin.personId,
      join(dir, "again.zip"),
    );
    const differences = args.check.manifest.files.filter(
      (f) =>
        again.manifest.files.find((x) => x.path === f.path)?.sha256 !==
        f.sha256,
    );
    assert.deepEqual(differences.map((f) => f.path).sort(), [
      "records/audit_entry.jsonl",
    ]);
    assert.equal(again.preview.records, args.check.preview.records + 1);
    const auth = createAuthService({ pool: h.app });
    const signIn = (email: string, password: string) =>
      auth.signIn({
        email,
        password,
        client: "phone",
        device_id: randomUUID(),
      });
    assert.ok(!(await signIn("ada@example.test", PASSWORD)).ok);
    assert.ok(!(await signIn("ivo.west@example.test", PASSWORD)).ok);
    assert.ok((await signIn("ada@example.test", password)).ok);
    const site = (await app.query("SELECT id FROM site LIMIT 1")).rows[0].id;
    const created = await withActor(h.app, args.admin.personId, (tx) =>
      createRecord(tx, "location", {
        site_id: site,
        name: "Cold Room",
        code: "CR",
      }),
    );
    assert.equal(
      (
        await app.query("SELECT FROM audit_entry WHERE record_id=$1", [
          created.id,
        ])
      ).rowCount,
      1,
    );
    await assert.rejects(
      withActor(h.app, args.admin.personId, (tx) =>
        createRecord(tx, "location", {
          site_id: site,
          parent_id: randomUUID(),
          name: "No parent",
          code: "NP",
        }),
      ),
    );
  });
});
