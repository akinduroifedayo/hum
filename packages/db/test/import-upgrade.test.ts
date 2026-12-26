import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { migrate, migrationsDir } from "../src/migrate.ts";
import { createRecord, withActor } from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

test("0171 preserves an existing import and allows an unlinked left-out row", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-import-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of fs.readdirSync(migrationsDir))
    if (name < "0171")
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
    await createRecord(tx, "import_batch", {
      site_id: site.id,
      number: 1,
      kind: "location",
      file_name: "dock.csv",
      headers: '["Name"]',
      columns: '["name"]',
      digest: "0".repeat(64),
    });
  });
  await insert("new", 0);
  const old = (await pool.query("SELECT * FROM import_batch_row")).rows[0];
  await migrate(pool);
  assert.deepEqual(
    (await pool.query("SELECT * FROM import_batch_row")).rows[0],
    { ...old, kind: null, origins: null },
  );
  await insert("left_out", 1);
  await assert.rejects(insert("other", 2), { code: "23514" });
});
