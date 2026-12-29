import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { copyFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { migrate, migrationFiles, migrationsDir } from "@hum/db";
import type { Pool } from "pg";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { restoreDatabase } from "./restore-db.ts";
import {
  before0181,
  before0226,
  editArchive,
  exported,
  limits,
  readArchive,
  server,
} from "./restore-fixture.ts";
import { importsAt } from "./restore-imports.ts";
import { seedOldWork } from "./restore-proof/old-work.ts";
import { seedPartRefresh } from "./restore-proof/part-refresh.ts";
import { startSyncHarness } from "./sync-harness.ts";

const part = "0236_import_part_refresh.sql";
const work = [
  "0181_first_week.sql",
  "0218_first_week_own_reports.sql",
  "0226_work_order_import.sql",
  "0227_work_order_import_undo.sql",
  "0228_import_work_orders.sql",
  "0231_reimport_cancelled_work_orders.sql",
];
server.migrations = migrationFiles();
const password = "Fresh reed mill phrase 85!";

async function receipts(pool: Pool) {
  return (
    await pool.query(
      `SELECT to_jsonb(f) - 'sync_txid' AS receipt FROM import_batch_refresh f
     ORDER BY batch_id,record_id`,
    )
  ).rows;
}

for (const feature of ["neither", "work_order", "part"] as const) {
  test(`restore a ZIP with ${feature} refresh support, then admit both kinds (#1508)`, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "hum-refresh-zip-"));
    const sourceFiles = server.migrations.filter(
      (name) => feature === "part" || name !== part,
    );
    for (const name of sourceFiles)
      await copyFile(join(migrationsDir, name), join(dir, name));
    const h = await startSyncHarness({ migrationDirectory: dir });
    t.after(() => h.close());
    const walk = feature === "work_order" ? await seedOldWork(h) : null;
    const parts =
      feature === "part"
        ? await seedPartRefresh(
            h.appPool,
            h.admin,
            (await h.createSite("Spindle Store", [])).id,
          )
        : null;
    const before = await receipts(h.pool);
    if (feature === "neither") assert.deepEqual(before, []);
    else assert.ok(before.some((r) => r.receipt.kind === feature));
    const path = join(dir, "plant.zip");
    let check = await exported(h.pool, h.admin, path);
    if (!walk) {
      // The current harness sets up first week and work-order tables. Reproduce
      // the older package layout, keeping every actual refresh receipt.
      const earlier = await editArchive(
        await readArchive(path),
        dir,
        (m, files) => {
          before0181(m, files);
          before0226(m, files);
          m.hum.migrations = m.hum.migrations.filter(
            (name) => !work.includes(name),
          );
        },
      );
      const read = await checkRestore(earlier, server, limits);
      assert.ok(read.ok, JSON.stringify(read));
      check = read;
    }
    assert.ok(check.older);
    assert.deepEqual(
      check.manifest.hum.migrations,
      sourceFiles.filter((name) => walk || !work.includes(name)),
    );
    assert.deepEqual(
      check.missingTables.sort(),
      walk
        ? []
        : ["first_week_list", "work_order_import", "work_order_import_undo"],
    );
    const target = await restoreDatabase();
    t.after(() => target.close());
    const client = await target.owner.connect();
    try {
      const result = await loadRestore({
        client,
        check,
        restoreId: randomUUID(),
        admin: {
          personId: h.admin,
          passwordHash: await hashPassword(password),
        },
      });
      assert.ok(result.ok, JSON.stringify(result));
    } finally {
      client.release();
    }
    assert.deepEqual(await migrate(target.owner), []);
    assert.deepEqual(await receipts(target.app), before);
    if (walk) {
      const api = await importsAt(target.app, walk.site, password);
      const report = await api.report(walk.again);
      assert.equal(
        report.outcomes.find((o) => o.source_id === "W-5")?.record_id,
        walk.cancelled,
      );
      assert.deepEqual(await api.look(walk.again), {
        state: "unavailable",
        before_restore: true,
      });
    }
    if (parts)
      await parts.check(
        target.app,
        await importsAt(target.app, parts.site, password),
      );
  });
}
