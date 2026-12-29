import assert from "node:assert/strict";
import { copyFile, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import type { Pool } from "pg";
import { migrate, migrationFiles, migrationsDir } from "../src/migrate.ts";
import { createRecord, withActor } from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

const work = "0231_reimport_cancelled_work_orders.sql";
const part = "0236_import_part_refresh.sql";
// The part-only candidate bc3faf96 already recorded this filename.
const original = `-- Part details follow the same refresh and Undo rules as assets (#1497, #1506).
ALTER TABLE import_batch_refresh
  DROP CONSTRAINT import_batch_refresh_kind_check,
  ADD CONSTRAINT import_batch_refresh_kind_check CHECK (kind IN ('location', 'asset', 'part'));

ALTER TABLE import_batch_missing
  DROP CONSTRAINT import_batch_missing_kind_check,
  ADD CONSTRAINT import_batch_missing_kind_check CHECK (kind IN ('location', 'asset', 'part'));
`;

async function start(t: TestContext, missing: string[], old = false) {
  const dir = await mkdtemp(join(tmpdir(), "hum-kinds-"));
  for (const file of migrationFiles()) {
    if (missing.includes(file)) continue;
    if (old && file === part) await writeFile(join(dir, file), original);
    else await copyFile(join(migrationsDir, file), join(dir, file));
  }
  const db = await freshDatabase(dir);
  t.after(db.close);
  return db.pool;
}

async function kinds(pool: Pool, extra = false) {
  const { rows } = await pool.query(
    `SELECT conname,pg_get_constraintdef(oid) AS def FROM pg_constraint
     WHERE conname IN ('import_batch_refresh_kind_check','import_batch_missing_kind_check')
     ORDER BY conname`,
  );
  const check = (...names: string[]) =>
    `CHECK ((kind = ANY (ARRAY[${names.map((n) => `'${n}'::text`).join(", ")}])))`;
  assert.deepEqual(rows, [
    {
      conname: "import_batch_missing_kind_check",
      def: check("location", "asset", "part"),
    },
    {
      conname: "import_batch_refresh_kind_check",
      def: check(
        "location",
        "asset",
        ...(extra ? ["meter"] : []),
        "part",
        "work_order",
      ),
    },
  ]);
}

async function receipt(pool: Pool, kind: string) {
  await withActor(pool, "system:test-setup", async (tx) => {
    const org = await createRecord(tx, "organisation", { name: "Reed Mill" });
    const site = await createRecord(tx, "site", {
      organisation_id: org.id,
      name: "Reed",
      code: "RD",
      time_zone: "UTC",
      currency: "EUR",
    });
    const batch = await createRecord(tx, "import_batch", {
      site_id: site.id,
      number: 1,
      kind: "asset",
      file_name: "reed.csv",
      headers: '["Name"]',
      columns: '["name"]',
      digest: "0".repeat(64),
    });
    await tx.client.query(
      `INSERT INTO import_batch_refresh(site_id,batch_id,record_id,kind,before,undone_at)
       VALUES ($1,$2,gen_random_uuid(),$3,CASE WHEN $3='work_order' THEN '{}'::jsonb ELSE '{"name":"Reed"}' END,
               CASE WHEN $3='work_order' THEN now() END)`,
      [site.id, batch.id, kind],
    );
  });
}

test("a fresh install admits both refresh receipts and rejects unknown kinds", async (t) => {
  const pool = await start(t, []);
  await kinds(pool);
  await receipt(pool, "part");
  await receipt(pool, "work_order");
  await assert.rejects(receipt(pool, "unknown"), {
    code: "23514",
    constraint: "import_batch_refresh_kind_check",
  });
});

for (const first of ["work_order", "part"]) {
  test(`0231 and 0236 preserve a populated ${first} receipt and converge`, async (t) => {
    const old = first === "part";
    const late = old ? work : part;
    const pool = await start(t, [late], old);
    await receipt(pool, first);
    const rows = async () =>
      (
        await pool.query(
          "SELECT to_jsonb(r) AS receipt FROM import_batch_refresh r",
        )
      ).rows;
    const before = await rows();
    assert.equal(before.length, 1);
    assert.deepEqual(await migrate(pool), [late]);
    assert.deepEqual(await rows(), before);
    await kinds(pool);
    await receipt(pool, old ? "work_order" : "part");
    assert.deepEqual(await migrate(pool), []);
  });
}

for (const first of [work, part]) {
  test(`an extra kind survives ${first} first`, async (t) => {
    const pool = await start(t, [work, part]);
    await pool.query(`ALTER TABLE import_batch_refresh DROP CONSTRAINT import_batch_refresh_kind_check,
      ADD CONSTRAINT import_batch_refresh_kind_check CHECK (kind IN ('location','asset','meter'))`);
    await receipt(pool, "meter");
    const dir = await mkdtemp(join(tmpdir(), "hum-first-"));
    await copyFile(join(migrationsDir, first), join(dir, first));
    assert.deepEqual(await migrate(pool, dir), [first]);
    assert.deepEqual(await migrate(pool), [first === work ? part : work]);
    await kinds(pool, true);
  });
}

test("0236 refuses an unfamiliar check without recording the migration", async (t) => {
  const pool = await start(t, [part]);
  await pool.query(`ALTER TABLE import_batch_refresh DROP CONSTRAINT import_batch_refresh_kind_check,
    ADD CONSTRAINT import_batch_refresh_kind_check CHECK (kind <> 'other')`);
  await assert.rejects(
    migrate(pool),
    /0236_import_part_refresh.sql failed: import_batch_refresh_kind_check is not/,
  );
  assert.equal(
    (await pool.query("SELECT FROM schema_migration WHERE name=$1", [part]))
      .rowCount,
    0,
  );
});
