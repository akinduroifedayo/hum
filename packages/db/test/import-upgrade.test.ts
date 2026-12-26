import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { migrate, migrationsDir } from "../src/migrate.ts";
import { createRecord, withActor } from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

test("0171 preserves live, undone and kept batches and allows an unlinked left-out row", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-import-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of fs.readdirSync(migrationsDir))
    if (!name.startsWith("0171_"))
      fs.copyFileSync(path.join(migrationsDir, name), path.join(dir, name));
  const { pool, close } = await freshDatabase(dir);
  t.after(close);
  const insert = async (result: string, position: number) => {
    await withActor(pool, "system:test-setup", async (tx) => {
      await tx.client.query(
        `INSERT INTO import_batch_row(site_id,batch_id,position,rows,name,result,reason,record_id)
 SELECT site_id,id,$2,'[2]','Dock',$1,CASE WHEN $1='left_out' THEN '{"code":"left_out"}'::jsonb END,CASE WHEN $1='new' THEN gen_random_uuid() END FROM import_batch`,
        [result, position],
      );
    });
  };
  await withActor(pool, "system:test-setup", async (tx) => {
    const org = await createRecord(tx, "organisation", { name: "Quay" });
    const site = await createRecord(tx, "site", {
      organisation_id: org.id,
      name: "Yard",
      code: "Q1",
      time_zone: "UTC",
      currency: "EUR",
    });
    for (const number of [1, 2, 3])
      await createRecord(tx, "import_batch", {
        site_id: site.id,
        number,
        ...(number > 1 && {
          undone_at: new Date(),
          undone_by: "system:test-setup",
        }),
        kind: "asset",
        file_name: "dock.csv",
        headers: '["Name"]',
        columns: '["name"]',
        digest: "0".repeat(64),
      });
  });
  await insert("new", 0);
  await withActor(pool, "system:test-setup", async (tx) => {
    await tx.client.query(
      "INSERT INTO import_batch_kept(site_id,batch_id,record_id,reason) SELECT r.site_id,b.id,r.record_id,'retired' FROM import_batch_row r JOIN import_batch b ON b.id=r.batch_id WHERE b.number=3",
    );
  });
  const rows = async () =>
    (
      await pool.query(
        "SELECT r.*, b.undone_at,k.reason AS kept FROM import_batch_row r JOIN import_batch b ON b.id=r.batch_id LEFT JOIN import_batch_kept k ON k.batch_id=b.id ORDER BY b.number",
      )
    ).rows;
  const old = await rows();
  assert.deepEqual(
    old.map((r) => [!!r.undone_at, r.kept]),
    [
      [false, null],
      [true, null],
      [true, "retired"],
    ],
  );
  await migrate(pool);
  assert.deepEqual(
    await rows(),
    old.map((r) => ({ ...r, kind: null, origins: null })),
  );
  await insert("left_out", 1);
  await assert.rejects(insert("other", 2), { code: "23514" });
});
