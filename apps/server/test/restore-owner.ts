// A disposable owner process. Stop at an actual SQL boundary, including
// after the backend committed but before the loader receives its answer.
import assert from "node:assert/strict";
import { migrationFiles } from "@hum/db";
import pg from "pg";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore, restoreCompleted } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import {
  claimedUploadSource,
  finishClaimedUpload,
} from "../src/restore-upload.ts";
import { limits } from "./restore-fixture.ts";

const [url, claimId, restoreId, point] = process.argv.slice(2);
assert.ok(url && claimId && restoreId);
const pool = new pg.Pool({ connectionString: url });
const client = await pool.connect();
try {
  assert.equal(
    (await client.query("SELECT session_user")).rows[0].session_user,
    "hum_owner",
  );
  const done = await restoreCompleted(client, restoreId);
  if (!done) {
    const check = await checkRestore(
      await claimedUploadSource(pool, claimId),
      { version: "1.9", migrations: migrationFiles() },
      limits,
    );
    assert.ok(check.ok);
    const personId = check.preview.admins[0]?.id;
    assert.ok(personId);
    const query = client.query.bind(client);
    let migrating = false,
      rotations = 0;
    function stop(at: string) {
      if (point === at) process.kill(process.pid, "SIGKILL");
    }
    Object.assign(client, {
      async query(sql: string, params?: unknown[]) {
        if (sql === "COMMIT") stop("before");
        const result = await query(sql, params);
        if (sql.includes("ALTER SCHEMA public RENAME")) stop("stage");
        if (sql.startsWith('INSERT INTO "')) stop("load");
        if (migrating && sql.startsWith("INSERT INTO schema_migration"))
          stop("migrate");
        if (sql.startsWith("UPDATE sync_epoch")) rotations++;
        if (sql === "COMMIT") stop("after");
        return result;
      },
    });
    const result = await loadRestore({
      client,
      check,
      restoreId,
      admin: {
        personId,
        passwordHash: await hashPassword("Winter grain mill 43!"),
      },
      onProgress(step) {
        migrating = step === "migrate";
      },
      async beforeCommit(c) {
        assert.equal(rotations, 0);
        assert.equal(
          (
            await c.query(
              "SELECT FROM restore_completion WHERE restore_id=$1",
              [restoreId],
            )
          ).rowCount,
          1,
        );
        await c.query("INSERT INTO jobs.finished VALUES($1)", [restoreId]);
        await finishClaimedUpload(c, claimId);
        stop("job");
      },
    });
    assert.ok(result.ok);
    assert.equal(rotations, 1);
  }
  process.stdout.write(done ? "found" : "retried");
} finally {
  client.release(true);
  await pool.end();
}
