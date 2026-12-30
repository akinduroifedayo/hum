import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import pg from "pg";
import { releaseClaimedUpload } from "../src/restore-upload.ts";
import { sendExport } from "./restore-claimed.ts";
import { restoreDatabase } from "./restore-db.ts";
import {
  before0200,
  editArchive,
  fixture,
  readArchive,
} from "./restore-fixture.ts";

const dir = await mkdtemp(join(tmpdir(), "owner-restart-"));
let path: string;
before(async () => {
  const source = join(dir, "current.zip");
  await fixture(source);
  path = await editArchive(await readArchive(source), dir, (m, files) => {
    m.hum.migrations = m.hum.migrations.filter((n) => !/^0(179|200)_/.test(n));
    delete m.left_out.restore_completion;
    before0200(m, files);
  });
});
after(() => rm(dir, { recursive: true, force: true }));

for (const point of ["stage", "load", "migrate", "job", "before", "after"]) {
  test(`a fresh owner resolves a kill at ${point}`, async (t) => {
    const h = await restoreDatabase();
    t.after(() => h.close());
    await h.owner.query(
      "CREATE SCHEMA jobs; CREATE TABLE jobs.finished(id uuid PRIMARY KEY)",
    );
    const owner = new URL(h.url);
    owner.username = "hum_owner";
    const id = randomUUID();
    const upload = await sendExport(h.app, path);
    let claimId = await upload.claim();
    const run = (cut: string) =>
      promisify(execFile)(
        process.execPath,
        [
          fileURLToPath(new URL("./restore-owner.ts", import.meta.url)),
          owner.href,
          claimId,
          id,
          cut,
        ],
        { env: {}, timeout: 120000 },
      );
    const state = async () =>
      (
        await h.owner.query(`SELECT *, 'public'::regnamespace::oid AS schema,
      to_regnamespace('hum_before_restore') AS holding,
      (SELECT jsonb_agg(to_jsonb(s) ORDER BY sequencename) FROM pg_sequences s WHERE schemaname='public') AS sequences,
      (SELECT count(*) FROM jobs.finished) AS jobs FROM sync_epoch`)
      ).rows;
    const initial = await state();
    await assert.rejects(run(point), { signal: "SIGKILL" });
    const committed = point === "after";
    assert.equal(
      await releaseClaimedUpload(h.owner, claimId),
      committed ? "gone" : "released",
    );
    const prior = await state();
    if (!committed) {
      assert.deepEqual(prior, initial);
      const status = await upload.uploads.status(upload.token);
      assert.ok(status.ok && status.state === "finalized");
      claimId = await upload.claim();
      const tables = await h.owner.query<{ tablename: string }>(
        "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT IN ('schema_migration','sync_epoch','hum_event_reader')",
      );
      for (const { tablename } of tables.rows)
        assert.equal(
          (
            await h.owner.query(
              `SELECT FROM public.${pg.escapeIdentifier(tablename)} LIMIT 1`,
            )
          ).rowCount,
          0,
          tablename,
        );
    }
    assert.equal(
      (await run("recover")).stdout,
      committed ? "found" : "retried",
    );
    assert.equal(
      (await h.owner.query("SELECT FROM restore_staging.upload")).rowCount,
      0,
    );
    assert.equal(
      (await h.owner.query("SELECT FROM restore_staging.upload_part")).rowCount,
      0,
    );
    const final = await state();
    if (committed) assert.deepEqual(final, prior);
    assert.notEqual(final[0].id, initial[0].id);
    assert.deepEqual(
      (
        await h.owner.query(`SELECT
      (SELECT array_agg(restore_id) FROM restore_completion) receipts,
      (SELECT array_agg(record_id) FROM audit_entry WHERE action='restore') audits,
      (SELECT array_agg(id) FROM jobs.finished) jobs`)
      ).rows,
      [{ receipts: [id], audits: [id], jobs: [id] }],
    );
    await assert.rejects(
      h.app.query("INSERT INTO jobs.finished DEFAULT VALUES"),
      { code: "42501" },
    );
  });
}
