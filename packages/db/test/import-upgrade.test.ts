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

test("0222 leaves every import, proposal and decision as it was, and takes only decisions that add up", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-import-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of fs.readdirSync(migrationsDir))
    if (!name.startsWith("0222_"))
      fs.copyFileSync(path.join(migrationsDir, name), path.join(dir, name));
  const { pool, close } = await freshDatabase(dir);
  t.after(close);
  const set = "0b7d3c64-51ae-4f0e-8c39-9a2f6e4d1b70";
  const actor = "system:test-setup";
  const digest = "0".repeat(64);
  const { site, batch } = await withActor(pool, actor, async (tx) => {
    const org = await createRecord(tx, "organisation", { name: "Quay" });
    const { id } = await createRecord(tx, "site", {
      organisation_id: org.id,
      name: "Yard",
      code: "Q1",
      time_zone: "UTC",
      currency: "EUR",
    });
    const made = await createRecord(tx, "import_batch", {
      site_id: id,
      number: 1,
      kind: "asset",
      file_name: "dock.csv",
      headers: '["Name"]',
      columns: '["name"]',
      digest,
    });
    await tx.client.query(
      `INSERT INTO import_proposal_set (id, site_id, files, request_digest,
         profile_id, profile_label, sent_digest)
       VALUES ($1, $2, '[]', $3, 'sample', 'Sample', $3)`,
      [set, id, digest],
    );
    await tx.client.query(
      `INSERT INTO import_proposal_decision (site_id, set_id, batch_id, target,
         about, heading, proposed, used, decision, row_count)
       VALUES ($1, $2, $3, 'f1s1c1', 'field', 'name', '["asset.name"]',
         '["asset.name"]', 'accepted', 3)`,
      [id, set, made.id],
    );
    return { site: id, batch: made.id };
  });
  const TABLES = [
    "import_batch",
    "import_proposal_set",
    "import_proposal_decision",
    "import_proposal_claim",
    "audit_entry",
  ];
  /** Every row, with the place it is stored at, so a rewrite would show. */
  const rows = async () =>
    Object.fromEntries(
      await Promise.all(
        TABLES.map(async (table) => [
          table,
          (
            await pool.query(
              `SELECT ctid::text, xmin::text, t.* FROM ${table} t ORDER BY ctid`,
            )
          ).rows,
        ]),
      ),
    );
  const old = await rows();
  assert.equal(old.import_proposal_decision?.length, 1);
  assert.deepEqual(await migrate(pool), ["0222_import_review.sql"]);
  assert.deepEqual(await rows(), old);

  const decide = (over: Record<string, unknown>) =>
    withActor(pool, actor, (tx) => {
      const row = {
        site_id: site,
        batch_id: batch,
        set_id: null,
        target: "f1s1c2",
        field: "asset.installed_on",
        match: null,
        proposed: null,
        decided: "day",
        outcome: "edited",
        by_hand: true,
        row_count: 2,
        ...over,
      };
      const names = Object.keys(row);
      return tx.client.query(
        `INSERT INTO import_review_decision (${names.join()})
         VALUES (${names.map((_, at) => `$${at + 1}`).join()})`,
        Object.values(row),
      );
    });
  await withActor(pool, actor, (tx) =>
    tx.client.query(
      `INSERT INTO import_review_set (id, site_id, files, request_digest,
         profile_id, profile_label, sent_digest)
       VALUES ($1, $2, '[]', $3, 'sample', 'Sample', $3)`,
      [set, site, digest],
    ),
  );
  const ai = { set_id: set, by_hand: false, proposed: "day" };
  for (const wrong of [
    { set_id: set },
    { by_hand: false },
    { ...ai, outcome: "accepted", decided: "month" },
    { ...ai, outcome: "edited", decided: "day" },
    { ...ai, outcome: "rejected", decided: "day" },
    { outcome: "accepted" },
    { decided: "matched" },
    { field: "asset.location", match: null, decided: "matched" },
    { field: "asset.location", match: 1, decided: "day" },
    { row_count: 0 },
    { target: "Coil" },
  ])
    await assert.rejects(
      decide(wrong),
      { code: "23514" },
      JSON.stringify(wrong),
    );
  await decide({ ...ai, outcome: "rejected", decided: null });
  await decide({});
  await assert.rejects(decide({ decided: "month" }), { code: "23505" });
  await decide({ field: "asset.location", match: 1, decided: "matched" });
  await decide({ field: "asset.location", match: 2, decided: "left_out" });
});
